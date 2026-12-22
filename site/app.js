(() => {
  const REPO = "Anantgoel2005/Reading-Room";
  const RELEASE_API = `https://api.github.com/repos/${REPO}/releases/latest`;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

  const installerLink = document.getElementById("download-installer");
  const installerMeta = document.getElementById("installer-meta");
  const portableLink = document.getElementById("download-portable");
  const portableMeta = document.getElementById("portable-meta");
  const versionText = document.getElementById("release-version-text");
  const checksumsLink = document.getElementById("checksums-link");
  const releaseNotesLink = document.getElementById("release-notes-link");
  const hashCmd = document.getElementById("hash-cmd");
  const copyBtn = document.getElementById("copy-hash-cmd");
  const header = document.getElementById("site-header");
  const scrollBar = document.getElementById("scroll-progress");

  const formatSize = (bytes) => {
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  async function hydrateLatestRelease() {
    try {
      const response = await fetch(RELEASE_API, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!response.ok) return;
      const release = await response.json();
      const assets = Array.isArray(release.assets) ? release.assets : [];
      const tag = release.tag_name || "";

      const installer = assets.find(
        (asset) => /\.exe$/i.test(asset.name) && /setup/i.test(asset.name),
      );
      const portable = assets.find(
        (asset) => /\.exe$/i.test(asset.name) && /portable/i.test(asset.name),
      );
      const checksums = assets.find((asset) => /sha256sums\.txt$/i.test(asset.name));

      if (tag && versionText) {
        versionText.textContent = `Latest: ${tag}`;
      }
      if (release.html_url && releaseNotesLink) {
        releaseNotesLink.href = release.html_url;
      }
      if (installer?.browser_download_url && installerLink) {
        installerLink.href = installer.browser_download_url;
        if (installerMeta) {
          const size = formatSize(installer.size);
          installerMeta.textContent = `Windows 10/11 (64-bit) · ${tag || "latest"}${size ? ` · ${size}` : ""}`;
        }
        if (hashCmd && installer.name) {
          hashCmd.textContent = `Get-FileHash .\\${installer.name} -Algorithm SHA256\nGet-Content .\\SHA256SUMS.txt`;
        }
      }
      if (portable?.browser_download_url && portableLink) {
        portableLink.href = portable.browser_download_url;
        if (portableMeta) {
          const size = formatSize(portable.size);
          portableMeta.textContent = `No install required${size ? ` · ${size}` : " · .exe"}`;
        }
      }
      if (checksums?.browser_download_url && checksumsLink) {
        checksumsLink.href = checksums.browser_download_url;
      }
    } catch {
      // Keep static fallback links when offline or rate-limited.
    }
  }

  // Smooth preview switcher with crossfade
  const previewImg = document.getElementById("preview-image");
  const previewCaption = document.getElementById("preview-caption");
  const previewTabs = Array.from(document.querySelectorAll(".preview-tab"));
  let switchToken = 0;

  for (const tab of previewTabs) {
    tab.addEventListener("click", () => {
      const src = tab.getAttribute("data-src");
      const caption = tab.getAttribute("data-caption");
      if (!src || !previewImg || previewImg.getAttribute("src") === src) return;

      for (const other of previewTabs) {
        other.classList.toggle("active", other === tab);
      }

      if (reducedMotion) {
        previewImg.src = src;
        if (caption && previewCaption) previewCaption.textContent = caption;
        return;
      }

      switchToken += 1;
      const currentToken = switchToken;
      previewImg.classList.add("is-switching");

      const preloader = new Image();
      preloader.onload = () => {
        if (currentToken !== switchToken) return;
        window.setTimeout(() => {
          if (currentToken !== switchToken) return;
          previewImg.src = src;
          if (caption && previewCaption) previewCaption.textContent = caption;
          previewImg.classList.remove("is-switching");
        }, 120);
      };
      preloader.onerror = () => {
        if (currentToken !== switchToken) return;
        previewImg.classList.remove("is-switching");
      };
      preloader.src = src;
    });
  }

  // Subtle 3D tilt on hero preview window for mouse users
  const stage = document.getElementById("preview-stage");
  const frame = document.getElementById("window-frame");
  if (stage && frame && !reducedMotion && window.matchMedia?.("(pointer: fine)")?.matches) {
    stage.addEventListener("pointermove", (event) => {
      const rect = stage.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - 0.5;
      const y = (event.clientY - rect.top) / rect.height - 0.5;
      frame.style.transform = `rotateX(${(-y * 3.2).toFixed(2)}deg) rotateY(${(x * 3.6).toFixed(2)}deg)`;
    });
    stage.addEventListener("pointerleave", () => {
      frame.style.transform = "";
    });
  }

  // Scroll progress bar & sticky header elevation
  let ticking = false;
  const updateScroll = () => {
    const scrollTop = window.scrollY || document.documentElement.scrollTop;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    if (header) header.classList.toggle("is-scrolled", scrollTop > 12);
    if (scrollBar) scrollBar.style.transform = `scaleX(${Math.min(1, Math.max(0, scrollTop / maxScroll))})`;
    ticking = false;
  };
  window.addEventListener(
    "scroll",
    () => {
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(updateScroll);
      }
    },
    { passive: true },
  );
  updateScroll();

  // Scroll-triggered reveals
  if (!reducedMotion && "IntersectionObserver" in window) {
    document.documentElement.classList.add("js-motion");
    const reveals = document.querySelectorAll(".reveal");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.14, rootMargin: "0px 0px -40px 0px" },
    );
    for (const element of reveals) {
      observer.observe(element);
    }
  }

  // Copy checksum command with visual feedback
  if (copyBtn && hashCmd) {
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(hashCmd.textContent || "");
        copyBtn.textContent = "Copied ✓";
        copyBtn.classList.add("copied");
        window.setTimeout(() => {
          copyBtn.textContent = "Copy";
          copyBtn.classList.remove("copied");
        }, 2000);
      } catch {
        copyBtn.textContent = "Copy failed";
      }
    });
  }

  void hydrateLatestRelease();
})();
