/** Deployed commit, built into the page and the server. Empty when run locally. */
export const BUILD_ID = process.env.BUILD_ID ?? "";
export const BUILD_HEADER = "X-Build-Id";
