import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        "terminal-bg": "#090B10",
        "terminal-panel": "#11151E",
        "terminal-elevated": "#171C28",
        "terminal-border": "#222938",
        "terminal-muted": "#8B95A7",
        "signal-emerald": "#10B981",
        "signal-amber": "#F59E0B",
        "signal-rose": "#F43F5E",
        "signal-sky": "#38BDF8",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        mono: ["var(--font-jetbrains-mono)", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
