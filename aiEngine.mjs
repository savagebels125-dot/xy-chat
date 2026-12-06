// Real AI Chatbot Engine for Stacey on XY Chat (Zie Chat)
// Uses Pollinations.ai free model by default (matching Xytrox Learn) with optional env keys and offline fallback.

export async function generateStaceyChatReply({ message, history = [], user = {} }) {
  const displayName = user.name || user.username || "friend";
  const hasLearn = Boolean(user.hasXytroxLearn);
  const course = user.courseOfStudy ? `Course/Focus: ${user.courseOfStudy}.` : "";

  const systemPrompt = `You are Stacey, a smart, friendly, natural conversational AI chatbot inside XY Chat (pronounced "Zie Chat"), part of the Xytrox ecosystem.
User: ${displayName} (@${user.username || "user"}). ${course}
Xytrox Learn member: ${hasLearn ? "Yes (Xytrox Learn Plus)" : "No"}.

Rules:
1. Reply naturally, clearly, and directly to whatever the user says — whether it's casual chat, a question, tech help, or studying.
2. Keep replies concise and conversational (unless they ask for detail).
3. Use conversation history for context and follow-ups.
4. Never output raw LaTeX $...$ delimiters; use plain text or Unicode math if needed.`;

  const recentHistory = Array.isArray(history)
    ? history
        .slice(-10)
        .filter((h) => h && h.text)
        .map((h) => ({
          role: h.senderUsername === "stacey" ? "assistant" : "user",
          content: String(h.text).slice(0, 900)
        }))
    : [];

  const geminiKey = process.env.XYTROX_PRO_GEMINI_KEY || "";
  if (geminiKey) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [
              ...recentHistory.map((h) => ({
                role: h.role === "assistant" ? "model" : "user",
                parts: [{ text: h.content }]
              })),
              { role: "user", parts: [{ text: message }] }
            ]
          })
        }
      );
      if (resp.ok) {
        const data = await resp.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text && text.trim()) return text.trim();
      }
    } catch {
      // fall through to Pollinations
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    const resp = await fetch("https://text.pollinations.ai/", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model: "openai-fast",
        messages: [
          { role: "system", content: systemPrompt },
          ...recentHistory,
          { role: "user", content: message }
        ]
      })
    });
    clearTimeout(timer);

    if (resp.ok) {
      const raw = await resp.text();
      if (raw && raw.trim().length > 1) {
        return raw.trim();
      }
    }
  } catch {
    // fall through to local fallback
  }

  return `Hey ${displayName}! I couldn't reach the cloud AI right now, so I'm running on my local fallback. Ask me again when signal stabilizes, or keep chatting in offline mode!`;
}
