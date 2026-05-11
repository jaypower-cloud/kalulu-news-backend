import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

const app = express();

app.use(cors());
app.use(express.json({ limit: "2mb" }));

const PORT = process.env.PORT || 3000;
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const OPENROUTER_MODEL = process.env.OPENROUTER_MODEL || "openrouter/free";

app.get("/", (req, res) => {
  res.json({
    status: "ok",
    service: "KALULU Online News Assistant Backend"
  });
});

app.post("/api/kalulu/news-assistant", async (req, res) => {
  console.log("KALULU request received");

  try {
    if (!OPENROUTER_API_KEY) {
      return res.status(500).json({
        error: "Server is missing OPENROUTER_API_KEY."
      });
    }

    const {
      projectTitle = "Untitled KALULU Project",
      recordingType = "General Recording",
      transcript = "",
      countryContext = "Zambia"
    } = req.body || {};

    const cleanTranscript = String(transcript)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 12000);

    if (!cleanTranscript) {
      return res.status(400).json({
        error: "Transcript is empty."
      });
    }

    const prompt = `
You are the Online News Assistant for KALULU, an offline-first journalism transcription app.

Project title: ${projectTitle}
Recording type: ${recordingType}
Country context: ${countryContext}

Return ONLY valid JSON in this exact structure:
{
  "overview": "A clear 2 paragraph overview of the story.",
  "headlines": ["Headline 1", "Headline 2", "Headline 3"],
  "newsScript": "A short broadcast news script written in neutral, factual language.",
  "anchorIntro": "A short anchor introduction suitable for television news."
}

Rules:
- Do not invent facts.
- Do not add names, places, figures or quotes that are not in the transcript.
- Keep the tone neutral and factual.
- Use clear broadcast English.
- Avoid promotional language.
- If something is unclear, say it needs verification.
- Do not mention BBC style.
- Do not mention that you are an AI model.

Transcript:
${cleanTranscript}
`;

    console.log("Sending request to OpenRouter using model:", OPENROUTER_MODEL);

    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
    }, 45000);

    let openRouterResponse;
    let rawText;

    try {
      openRouterResponse = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        signal: controller.signal,
        headers: {
          "Authorization": `Bearer ${OPENROUTER_API_KEY}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://kalulu.app",
          "X-Title": "KALULU News Assistant"
        },
        body: JSON.stringify({
          model: OPENROUTER_MODEL,
          messages: [
            {
              role: "user",
              content: prompt
            }
          ],
          temperature: 0.2,
          max_tokens: 900
        })
      });

      rawText = await openRouterResponse.text();
    } finally {
      clearTimeout(timeout);
    }

    if (!openRouterResponse.ok) {
      console.log("OpenRouter error:", rawText);

      return res.status(openRouterResponse.status).json({
        error: "OpenRouter request failed.",
        details: rawText
      });
    }

    const openRouterJson = JSON.parse(rawText);
    const content =
      openRouterJson?.choices?.[0]?.message?.content?.trim() || "";

    if (!content) {
      return res.status(502).json({
        error: "AI model returned an empty response."
      });
    }

    console.log("AI response received");

    const parsed = extractJson(content);

    return res.json({
      overview: String(parsed.overview || "").trim(),
      headlines: Array.isArray(parsed.headlines)
        ? parsed.headlines.map(String).filter(Boolean).slice(0, 5)
        : [],
      newsScript: String(parsed.newsScript || "").trim(),
      anchorIntro: String(parsed.anchorIntro || "").trim()
    });
  } catch (error) {
    console.log("Backend error:", error);

    if (error.name === "AbortError") {
      return res.status(504).json({
        error: "AI request timed out after 45 seconds. Try again or use another free model."
      });
    }

    return res.status(500).json({
      error: "KALULU backend failed.",
      details: error.message || "Unknown error"
    });
  }
});

function extractJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    const firstBrace = text.indexOf("{");
    const lastBrace = text.lastIndexOf("}");

    if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
      throw new Error("AI response did not contain valid JSON.");
    }

    const jsonText = text.slice(firstBrace, lastBrace + 1);
    return JSON.parse(jsonText);
  }
}

app.listen(PORT, () => {
  console.log(`KALULU backend running on port ${PORT}`);
});