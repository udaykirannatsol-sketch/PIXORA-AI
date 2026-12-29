import { env } from "../config/env";
import { HttpError } from "../utils/http";

const sizes: Record<string, string> = {
  "1:1": "1024x1024",
  "16:9": "1536x1024",
  "9:16": "1024x1536",
  "4:3": "1536x1024"
};

export async function generateImage(input: {
  prompt: string;
  negativePrompt?: string;
  style?: string;
  aspectRatio: string;
}) {
  if (!env.OPENAI_API_KEY) {
    throw new HttpError(503, "Image generation is not configured. Add OPENAI_API_KEY to backend/.env.");
  }

  const promptParts = [
    input.prompt,
    input.style ? `Visual style: ${input.style}.` : "",
    input.negativePrompt ? `Avoid: ${input.negativePrompt}` : ""
  ].filter(Boolean);
  let response: Response;
  try {
    response = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: env.IMAGE_MODEL,
        prompt: promptParts.join("\n\n"),
        size: sizes[input.aspectRatio] ?? sizes["1:1"],
        n: 1
      }),
      signal: AbortSignal.timeout(120_000)
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    throw new HttpError(502, timedOut ? "Image generation timed out. Please retry." : "Could not reach the image provider. Please retry.");
  }
  const result = (await response.json().catch(() => ({}))) as {
    data?: Array<{ url?: string; b64_json?: string }>;
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new HttpError(response.status === 429 ? 429 : 502, result.error?.message ?? "The image provider could not complete this request.");
  }
  const image = result.data?.[0];
  if (image?.url) return image.url;
  if (image?.b64_json) return `data:image/png;base64,${image.b64_json}`;
  throw new HttpError(502, "The image provider returned no image.");
}
