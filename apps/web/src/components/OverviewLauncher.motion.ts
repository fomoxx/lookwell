const IDLE = ["blink", "ears", "tilt", "nap", "wave", "chase"] as const;
type Motion = (typeof IDLE)[number] | "purr" | "land" | "wake";

export function createCatMotion(svg: SVGSVGElement, getCenter: () => { x: number; y: number }) {
  const gaze = svg.querySelector<SVGGElement>('[data-part="gaze"]')!;
  const playing: Animation[] = [];
  let timer: number | undefined;
  let last: Motion | undefined;
  let tracking = false;

  function animate(part: string, frames: PropertyIndexedKeyframes, duration: number) {
    const node = svg.querySelector(`[data-part="${part}"]`);
    if (node) playing.push(node.animate(frames, { duration, easing: "ease-in-out" }));
  }

  function stop() {
    window.clearTimeout(timer);
    for (const animation of playing) animation.cancel();
    playing.length = 0;
  }

  function schedule(first = false) {
    timer = window.setTimeout(
      () => {
        const choices = IDLE.filter((name) => name !== last);
        play(choices[Math.floor(Math.random() * choices.length)]!);
      },
      first ? 4500 + Math.random() * 5000 : 15000 + Math.random() * 24000,
    );
  }

  function play(name: Motion) {
    stop();
    if (document.hidden) return;
    last = name;
    const pop = [0, 1, 1, 1, 0];
    const turn = Math.random() < 0.5 ? -11 : 11;
    const move = (part: string, duration: number, ...steps: string[]) =>
      animate(part, { transform: ["none", ...steps, "none"] }, duration);
    switch (name) {
      case "blink":
        move("eyes", 230, "scaleY(.04)");
        break;
      case "ears":
        move("left", 540, "rotate(-17deg)", "rotate(5deg)", "rotate(-11deg)");
        move("right", 620, "none", "rotate(13deg)");
        break;
      case "tilt":
        move("head", 1250, `rotate(${turn}deg)`, `rotate(${turn}deg)`);
        move("star", 940, "rotate(-55deg) scale(1.25)");
        move("left", 710, "rotate(-13deg)");
        break;
      case "nap":
        move(
          "head",
          2500,
          "translateY(4px) rotate(-7deg) scaleY(.91)",
          "translateY(3px) rotate(-7deg) scaleY(.95)",
          "translateY(4px) rotate(-7deg) scaleY(.91)",
        );
        move("eyes", 2500, "scaleY(.13)", "scaleY(.13)", "scaleY(.13)", "scaleY(.13)");
        animate(
          "sleep",
          { opacity: pop, transform: ["translateY(4px)", "translate(-7px,-15px)"] },
          2500,
        );
        break;
      case "wave":
      case "purr": {
        const duration = 1350;
        animate("eyes", { opacity: [1, 0, 0, 0, 1] }, duration);
        animate("smile", { opacity: pop }, duration);
        move(
          "head",
          duration,
          "translateY(-2px) rotate(7deg)",
          "rotate(-4deg)",
          "translateY(-3px) rotate(5deg)",
        );
        move("left", duration, "rotate(-15deg)", "rotate(-20deg)");
        move("right", duration, "rotate(16deg)", "rotate(20deg)");
        if (name === "purr") {
          animate(
            "heart",
            {
              opacity: pop,
              transform: ["scale(.45)", "translate(4px,-10px) scale(1.1)", "translate(-2px,-21px)"],
            },
            duration,
          );
        } else {
          animate(
            "paw",
            {
              opacity: pop,
              transform: [
                "translateY(7px)",
                "rotate(-24deg)",
                "rotate(15deg)",
                "rotate(-25deg)",
                "translateY(7px)",
              ],
            },
            duration,
          );
        }
        break;
      }
      case "chase":
        move(
          "star",
          1400,
          "translate(-22px,-14px) rotate(110deg)",
          "translate(-55px,-5px) rotate(210deg)",
          "translate(-48px,7px) scale(.4)",
        );
        move("gaze", 1400, "translateY(-2px)", "translate(-3px,-2px)");
        move(
          "head",
          1400,
          "translateY(4px) scale(1.09,.84)",
          "translate(-8px,-12px) rotate(-10deg)",
          "translateY(2px) scaleY(.9)",
        );
        animate(
          "paw",
          {
            opacity: [0, 0, 1, 1, 0],
            transform: ["none", "translate(-7px,-25px) rotate(-28deg)", "none"],
          },
          1300,
        );
        break;
      case "land":
        move("head", 420, "translateY(3px) scale(1.1,.84)", "translateY(-3px)");
        break;
      case "wake":
        move(
          "head",
          920,
          "translateY(2px) scaleY(.9)",
          "translateY(-10px)",
          "scaleY(.9)",
          "translateY(-4px)",
        );
        move("star", 920, "rotate(90deg) scale(1.4)");
        animate("alert", { opacity: pop, transform: ["none", "translate(-3px,-5px)"] }, 920);
        break;
    }
    schedule();
  }

  function relax() {
    if (!tracking) return;
    tracking = false;
    gaze.style.removeProperty("transform");
  }

  function look(event: PointerEvent) {
    if (event.pointerType === "touch" || event.buttons) return;
    const center = getCenter();
    const dx = event.clientX - center.x;
    const dy = event.clientY - center.y;
    const distance = Math.hypot(dx, dy);
    if (distance > 180) return relax();
    tracking = true;
    const scale = 2.6 / Math.max(distance, 38);
    gaze.style.transform = `translate(${(dx * scale - 1).toFixed(1)}px,${(dy * scale).toFixed(1)}px)`;
  }

  function visibility() {
    stop();
    relax();
    if (!document.hidden) schedule(true);
  }

  document.addEventListener("visibilitychange", visibility);
  document.addEventListener("pointermove", look, { passive: true });
  document.addEventListener("pointerleave", relax);
  visibility();
  return {
    play,
    dispose() {
      stop();
      relax();
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("pointermove", look);
      document.removeEventListener("pointerleave", relax);
    },
  };
}
