import "@fontsource-variable/inter";
import "./site.css";
import "./landing.css";

const optics = document.querySelector<HTMLElement>("#optics")!;
const toggle = document.querySelector<HTMLButtonElement>("#motion-toggle")!;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let paused = false;

function updateMotion(): void {
  optics.classList.toggle("motion-paused", paused || reducedMotion.matches);
  toggle.hidden = reducedMotion.matches;
  toggle.textContent = paused ? "Resume animation" : "Pause animation";
}

toggle.addEventListener("click", () => {
  paused = !paused;
  updateMotion();
});

reducedMotion.addEventListener("change", updateMotion);
updateMotion();
