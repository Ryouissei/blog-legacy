import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import kvIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/kv-incremental-cache";
import { withRegionalCache } from "@opennextjs/cloudflare/overrides/incremental-cache/regional-cache";
import memoryQueue from "@opennextjs/cloudflare/overrides/queue/memory-queue";

const config = {
  ...defineCloudflareConfig({
    incrementalCache: withRegionalCache(kvIncrementalCache, {
      mode: "long-lived",
    }),
    queue: memoryQueue,
    enableCacheInterception: true,
  }),
  buildCommand: "yarn build:app",
};

export default config;
