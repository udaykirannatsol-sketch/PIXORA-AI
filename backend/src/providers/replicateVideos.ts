import { env } from "../config/env";
import { HttpError } from "../utils/http";

type ReplicatePrediction = {
  id: string;
  status: "starting" | "processing" | "succeeded" | "failed" | "canceled";
  output?: string | string[] | null;
  error?: string | null;
  urls?: { get?: string };
};

function requireToken() {
  if (!env.REPLICATE_API_TOKEN) {
    throw new HttpError(503, "Video generation is not configured. Add REPLICATE_API_TOKEN to backend/.env.");
  }
}

export async function startVideo(input: {
  prompt: string;
  aspectRatio: string;
  durationSeconds: number;
  imageData?: string;
}) {
  requireToken();
  const model = input.imageData ? env.REPLICATE_IMAGE_VIDEO_MODEL : env.REPLICATE_TEXT_VIDEO_MODEL;
  if (!model) {
    throw new HttpError(
      503,
      `Configure ${input.imageData ? "REPLICATE_IMAGE_VIDEO_MODEL" : "REPLICATE_TEXT_VIDEO_MODEL"} with a supported Replicate model slug.`
    );
  }

  const modelSlug = model.replace(/^\/|\/$/g, "");
  const modelInput: Record<string, unknown> = {
    prompt: input.prompt,
    aspect_ratio: input.aspectRatio,
    duration: input.durationSeconds
  };
  if (input.imageData) modelInput[env.REPLICATE_IMAGE_INPUT_FIELD] = input.imageData;

  let response: Response;
  try {
    response = await fetch(`https://api.replicate.com/v1/models/${modelSlug}/predictions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.REPLICATE_API_TOKEN}`,
        "Content-Type": "application/json",
        Prefer: "wait=1"
      },
      body: JSON.stringify({ input: modelInput }),
      signal: AbortSignal.timeout(30_000)
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    throw new HttpError(502, timedOut ? "Video provider timed out while accepting the job. Please retry." : "Could not reach the video provider. Please retry.");
  }
  const prediction = (await response.json().catch(() => ({}))) as ReplicatePrediction & { detail?: string };
  if (!response.ok || !prediction.id) {
    throw new HttpError(
      response.status === 429 ? 429 : 502,
      prediction.detail ?? "The video provider rejected this request. Check that the configured model accepts the selected inputs."
    );
  }
  return { id: prediction.id, model: modelSlug, prediction };
}

export async function getVideoJob(jobId: string) {
  requireToken();
  let response: Response;
  try {
    response = await fetch(`https://api.replicate.com/v1/predictions/${encodeURIComponent(jobId)}`, {
      headers: { Authorization: `Bearer ${env.REPLICATE_API_TOKEN}` },
      signal: AbortSignal.timeout(20_000)
    });
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    throw new HttpError(502, timedOut ? "Checking video generation timed out. Please retry." : "Could not reach the video provider to check job status.");
  }
  const prediction = (await response.json().catch(() => ({}))) as ReplicatePrediction & { detail?: string };
  if (!response.ok) {
    throw new HttpError(502, prediction.detail ?? "Could not retrieve the video generation status.");
  }
  return prediction;
}

export function outputUrl(output: ReplicatePrediction["output"]): string | undefined {
  const candidate = Array.isArray(output) ? output[0] : output;
  return typeof candidate === "string" ? candidate : undefined;
}
