/** Plain-language cloud errors. Pure; no browser APIs. */

export const CLOUD_UNREACHABLE = "Couldn't reach the cloud. Nothing is lost; we'll retry.";
const MAX_ERROR_CHARS = 120;

const NETWORK = /failed to fetch|networkerror|network request failed|load failed|network error|timed? ?out|timeout|etimedout|econnrefused|enotfound|err_internet_disconnected|aborterror|fetch failed/i;

const messageOf = (err: unknown): string => {
  if (typeof err === "string") return err;
  if (err && typeof err === "object" && "message" in err && typeof (err as { message: unknown }).message === "string") {
    const e = err as { name?: unknown; message: string };
    return typeof e.name === "string" && e.name !== "Error" && !e.message.startsWith(e.name) ? `${e.name}: ${e.message}` : e.message;
  }
  return "";
};

/** True when the error means the network (or the project host) could not be reached. */
export function isNetworkError(err: unknown): boolean {
  return NETWORK.test(messageOf(err));
}

/** A message for the person: the network case in plain words, anything else with its text shortened. */
export function friendlyCloudError(err: unknown): string {
  const raw = messageOf(err).replace(/^(Type)?Error:\s*/i, "").replace(/\s+/g, " ").trim();
  if (isNetworkError(err)) return CLOUD_UNREACHABLE;
  if (!raw) return "Something went wrong talking to the cloud. We'll retry.";
  return raw.length > MAX_ERROR_CHARS ? `${raw.slice(0, MAX_ERROR_CHARS - 1).trimEnd()}…` : raw;
}
