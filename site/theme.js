// Runs before the page is drawn, so a dark page never flashes white.
document.documentElement.dataset.theme = localStorage.getItem("finsec-theme") || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
