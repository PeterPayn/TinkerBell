// Duration of one fade, read from the theme (--fade). 0 when the system asks for reduced motion.
export const ms = (): number => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fade")) || 0;
