document.querySelectorAll('a[href*="DrM4zxoAAAAAJ"]').forEach((link) => {
  link.href = link.href.replace("DrM4zxoAAAAAJ", "DrM4zxoAAAAJ");
});

const navToggle = document.querySelector(".nav-toggle");
const siteNav = document.querySelector(".site-nav");

if (navToggle && siteNav) {
  navToggle.addEventListener("click", () => {
    const open = siteNav.classList.toggle("open");
    navToggle.setAttribute("aria-expanded", String(open));
  });

  siteNav.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      siteNav.classList.remove("open");
      navToggle.setAttribute("aria-expanded", "false");
    });
  });
}

const year = document.querySelector("#year");
if (year) {
  year.textContent = String(new Date().getFullYear());
}

const heroVideoButton = document.querySelector(".hero-video-button");
const heroVideoDialog = document.querySelector(".hero-video-dialog");
if (heroVideoButton && heroVideoDialog) {
  const video = heroVideoDialog.querySelector("video");
  heroVideoButton.addEventListener("click", () => {
    heroVideoDialog.showModal();
    video.play().catch(() => {});
  });
  heroVideoDialog.querySelector(".hero-video-close").addEventListener("click", () => heroVideoDialog.close());
  heroVideoDialog.addEventListener("click", (event) => {
    if (event.target === heroVideoDialog) heroVideoDialog.close();
  });
  heroVideoDialog.addEventListener("close", () => {
    video.pause();
    video.currentTime = 0;
    heroVideoButton.focus();
  });
}

const fieldFilm = document.querySelector("[data-field-film]");
if (fieldFilm && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const track = fieldFilm.querySelector("[data-field-film-track]");
  const group = track?.querySelector(".field-film-group");
  const toggle = document.querySelector("[data-field-film-toggle]");

  if (track && group && toggle) {
    const duplicate = group.cloneNode(true);
    duplicate.setAttribute("aria-hidden", "true");
    track.append(duplicate);
    track.classList.add("is-animated");
    toggle.hidden = false;
    toggle.addEventListener("click", () => {
      const paused = track.classList.toggle("is-paused");
      toggle.setAttribute("aria-pressed", String(paused));
      toggle.textContent = paused ? "Play photos" : "Pause photos";
    });
  }
}

const revealItems = document.querySelectorAll(".reveal");
if ("IntersectionObserver" in window) {
  const revealObserver = new IntersectionObserver(
    (entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("visible");
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12 }
  );

  revealItems.forEach((item) => revealObserver.observe(item));
} else {
  revealItems.forEach((item) => item.classList.add("visible"));
}


// Archive sections are held at one shared height so the three read as equal
// blocks; anything below the fold is reached with the toggle. The control is
// hidden where a section already fits, so it never promises hidden content.
document.querySelectorAll(".update-list-toggle").forEach((toggle) => {
  const section = toggle.closest(".updates-list");
  const list = section && section.querySelector(".update-entry-list");
  if (!list) return;

  const overflows = () => list.scrollHeight > list.clientHeight + 2;

  const sync = () => {
    if (section.classList.contains("is-expanded")) return;
    toggle.hidden = !overflows();
  };

  toggle.addEventListener("click", () => {
    const open = section.classList.toggle("is-expanded");
    toggle.setAttribute("aria-expanded", String(open));
    toggle.textContent = open
      ? "Show fewer " + toggle.dataset.label
      : "Show all " + toggle.dataset.count + " " + toggle.dataset.label;
  });

  sync();
  window.addEventListener("resize", sync);
});

document.querySelectorAll(".about-page .photo-wall-section").forEach((section) => {
  const wall = section.querySelector(".photo-wall");
  const heading = section.querySelector(".section-heading");
  const title = heading?.querySelector("h2")?.textContent;
  if (!wall || !heading || !title) return;

  const controls = document.createElement("div");
  controls.className = "photo-carousel-controls";
  const buttons = [-1, 1].map((direction) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", `${direction < 0 ? "Previous" : "Next"} ${title} photos`);
    button.setAttribute("aria-controls", wall.id);
    button.innerHTML = direction < 0 ? "&#8249;" : "&#8250;";
    button.addEventListener("click", () => {
      const step = wall.firstElementChild.offsetWidth + parseFloat(getComputedStyle(wall).gap);
      wall.scrollBy({
        left: direction * step,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    });
    controls.appendChild(button);
    return button;
  });
  heading.appendChild(controls);

  const sync = () => {
    buttons[0].disabled = wall.scrollLeft <= 2;
    buttons[1].disabled = wall.scrollLeft >= wall.scrollWidth - wall.clientWidth - 2;
  };
  wall.addEventListener("scroll", sync, { passive: true });
  window.addEventListener("resize", sync);
  sync();
});

// Wall photos are cropped to thumbnails, so clicking one opens the full
// frame uncropped, and you can move through the rest of that wall without
// closing. Keyboard reachable, and returns focus where it started.
(() => {
  const walls = [...document.querySelectorAll(".photo-wall")];
  const items = [...document.querySelectorAll(".photo-wall-item")];
  if (!items.length) return;

  const box = document.createElement("div");
  box.className = "lightbox";
  box.hidden = true;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.innerHTML =
    '<button class="lightbox-close" type="button" aria-label="Close">&times;</button>' +
    '<button class="lightbox-nav lightbox-prev" type="button" aria-label="Previous photo">&#8249;</button>' +
    '<button class="lightbox-nav lightbox-next" type="button" aria-label="Next photo">&#8250;</button>' +
    '<figure><img alt=""><figcaption></figcaption></figure>' +
    '<p class="lightbox-count" aria-live="polite"></p>';
  document.body.appendChild(box);

  const img = box.querySelector("img");
  const cap = box.querySelector("figcaption");
  const count = box.querySelector(".lightbox-count");
  const closeBtn = box.querySelector(".lightbox-close");
  const prevBtn = box.querySelector(".lightbox-prev");
  const nextBtn = box.querySelector(".lightbox-next");

  let group = [];
  let index = 0;
  let opener = null;

  const show = (i) => {
    index = (i + group.length) % group.length;   // wrap at either end
    const figure = group[index];
    const source = figure.querySelector("img");
    img.src = source.currentSrc || source.src;
    img.alt = source.alt || "";
    cap.textContent = figure.querySelector("figcaption")?.textContent || "";
    count.textContent = `${index + 1} / ${group.length}`;
  };

  const open = (figure, selection) => {
    const wall = walls.find((w) => w.contains(figure));
    group = selection || (wall ? [...wall.querySelectorAll(".photo-wall-item")] : items);
    opener = figure;
    box.setAttribute("aria-label", selection ? selection[0].dataset.photoSite + " field photos" : wall?.getAttribute("aria-label") || "Photos");
    show(group.indexOf(figure));
    box.hidden = false;
    document.body.style.overflow = "hidden";
    closeBtn.focus();
  };

  const close = () => {
    box.hidden = true;
    img.removeAttribute("src");
    document.body.style.overflow = "";
    if (opener?.id && location.hash === "#" + opener.id) {
      const section = group[index].closest(".photo-wall-section");
      if (section?.id) history.replaceState(history.state, "", "#" + section.id);
    }
    group[index]?.focus();
    opener = null;
  };

  items.forEach((figure) => {
    figure.tabIndex = 0;
    figure.setAttribute("role", "button");
    figure.addEventListener("click", () => open(figure));
    figure.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        open(figure);
      }
    });
  });

  prevBtn.addEventListener("click", () => show(index - 1));
  nextBtn.addEventListener("click", () => show(index + 1));
  closeBtn.addEventListener("click", close);

  // Map links collect captioned photos across the different field galleries.
  const openLinkedSite = () => {
    const target = document.getElementById(location.hash.slice(1));
    const site = target?.dataset.photoSite;
    if (site) open(target, items.filter(item => item.dataset.photoSite === site));
    else if (!box.hidden) close();
  };
  window.addEventListener("hashchange", openLinkedSite);
  openLinkedSite();

  box.addEventListener("click", (event) => {
    if (event.target === box || event.target.tagName === "FIGURE") close();
  });

  document.addEventListener("keydown", (event) => {
    if (box.hidden) return;
    if (event.key === "Escape") close();
    else if (event.key === "ArrowRight") show(index + 1);
    else if (event.key === "ArrowLeft") show(index - 1);
  });

  // horizontal wheel / trackpad swipe steps through the wall
  let wheelLock = 0;
  box.addEventListener("wheel", (event) => {
    if (box.hidden) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (Math.abs(delta) < 12 || Date.now() < wheelLock) return;
    wheelLock = Date.now() + 260;
    show(index + (delta > 0 ? 1 : -1));
  }, { passive: true });
})();
