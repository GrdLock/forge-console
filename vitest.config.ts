import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "simulator",
      "device",
      "shell",
      "game-kit",
      "game-lib",
      "games",
      "adapters/*",
      "ai-service",
      "art-kit",
      "home-link",
      "pc-helper",
      "benchmark",
      "emulator",
      "platform",
      "spikes/*",
      {
        test: {
          name: "repo",
          include: ["tests/**/*.test.ts"],
          environment: "node",
        },
      },
    ],
  },
});
