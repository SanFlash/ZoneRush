import type { Config } from "tailwindcss";
const config: Config = {
  content: ["./app/**/*.{js,ts,jsx,tsx,mdx}", "./components/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: { extend: { colors: { ink: "#080D18", panel: "#111B2D", neon: "#73F7D4" }, boxShadow: { glow: "0 0 35px rgba(115,247,212,.18)" } } },
  plugins: []
};
export default config;