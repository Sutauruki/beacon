/** @type {import('tailwindcss').Config} */
// Colours are RGB triplets in index.css (:root) so Tailwind's opacity
// modifiers work (bg-lamp/15 etc.). To retheme Beacon, edit the variables
// there -- nothing in the components hard-codes a colour.
const c = (name) => `rgb(var(--${name}) / <alpha-value>)`;

export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: c("bg"),
        side: c("bg-side"),
        raised: c("bg-raised"),
        hover: c("bg-hover"),
        inset: c("bg-inset"),
        line: c("line"),
        "line-strong": c("line-strong"),
        hi: c("text"),
        dim: c("text-dim"),
        faint: c("text-faint"),
        lamp: c("lamp"),
        ok: c("ok"),
        info: c("info"),
        warn: c("warn"),
        bad: c("bad"),
      },
      fontFamily: {
        sans: [
          '"Segoe UI Variable Text"',
          '"Segoe UI"',
          "system-ui",
          "-apple-system",
          "Ubuntu",
          "Cantarell",
          '"Noto Sans"',
          "sans-serif",
        ],
        mono: [
          '"JetBrains Mono Variable"',
          '"Cascadia Mono"',
          "ui-monospace",
          "Consolas",
          "monospace",
        ],
      },
      fontSize: {
        xs: ["11.5px", "16px"],
        sm: ["12.5px", "18px"],
        base: ["13px", "19px"],
        lg: ["15px", "22px"],
        xl: ["19px", "26px"],
        "2xl": ["26px", "30px"],
      },
      borderRadius: { sm: "4px", DEFAULT: "6px", md: "6px", lg: "8px" },
      keyframes: {
        "view-in": {
          from: { opacity: "0", transform: "translateY(3px)" },
          to: { opacity: "1", transform: "none" },
        },
        "toast-in": {
          from: { opacity: "0", transform: "translateY(8px) scale(.98)" },
          to: { opacity: "1", transform: "none" },
        },
        ring: {
          "0%": { transform: "scale(.6)", opacity: ".7" },
          "100%": { transform: "scale(2.4)", opacity: "0" },
        },
        "row-in": {
          from: { backgroundColor: "rgb(var(--lamp) / .16)" },
          to: { backgroundColor: "transparent" },
        },
        nudge: {
          "0%,100%": { transform: "translateX(0)" },
          "20%": { transform: "translateX(-5px)" },
          "40%": { transform: "translateX(4px)" },
          "60%": { transform: "translateX(-3px)" },
          "80%": { transform: "translateX(2px)" },
        },
        shimmer: {
          "0%": { backgroundPosition: "200% 0" },
          "100%": { backgroundPosition: "-200% 0" },
        },
      },
      animation: {
        "view-in": "view-in 160ms ease-out",
        "toast-in": "toast-in 180ms ease-out",
        ring: "ring 2.4s ease-out infinite",
        "row-in": "row-in 1.4s ease-out",
        nudge: "nudge 0.4s ease-in-out",
        shimmer: "shimmer 1.8s linear infinite",
      },
    },
  },
  plugins: [],
};
