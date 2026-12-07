import { BLOG_ASSETS } from "../../../config/site.js";

export function mountImageLightbox() {
  const gallery = document.querySelector("#post-content");
  const imageSelector = "img:not(.emoji, .no-zoom)";
  const zoomImgs = Array.from(gallery?.querySelectorAll(imageSelector) ?? []);
  if (!zoomImgs.length) return;

  const vendorBase = `${BLOG_ASSETS}/vendor/photoswipe/`;

  function loadCSS(href) {
    var link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    document.head.appendChild(link);
  }

  function loadScript(src, callback) {
    var script = document.createElement("script");
    script.src = src;
    script.onload = callback;
    document.body.appendChild(script);
  }

  loadCSS(vendorBase + "photoswipe.css");

  loadScript(vendorBase + "photoswipe.umd.min.js", function () {
    loadScript(vendorBase + "photoswipe-lightbox.umd.min.js", function () {
      var lightbox = new window.PhotoSwipeLightbox({
        gallery,
        children: imageSelector,
        pswpModule: window.PhotoSwipe,
        bgOpacity: 0.92,
        padding: { top: 44, bottom: 24, left: 16, right: 16 }
      });

      lightbox.addFilter("domItemData", function (itemData, element) {
        if (!element) return itemData;
        itemData.src = element.getAttribute("data-pswp-src") || element.currentSrc || element.src;
        itemData.w = element.naturalWidth || window.innerWidth;
        itemData.h = element.naturalHeight || window.innerHeight;
        itemData.msrc = element.src;
        return itemData;
      });

      lightbox.on("uiRegister", function () {
        lightbox.pswp.ui.registerElement({
          name: "custom-caption",
          order: 9,
          isButton: false,
          appendTo: "root",
          html: "",
          onInit: function (el, pswp) {
            pswp.on("change", function () {
              var curr = pswp.currSlide.data.element;
              var alt = curr ? (curr.getAttribute("alt") || "") : "";
              el.replaceChildren();
              if (alt) {
                const caption = document.createElement("div");
                caption.className = "pswp-caption";
                caption.textContent = alt;
                el.appendChild(caption);
              }
            });
          }
        });
      });

      lightbox.init();
      gallery.querySelectorAll(".post-image-original").forEach(link => {
        const index = zoomImgs.indexOf(link.previousElementSibling);
        if (index < 0) return;
        link.addEventListener("click", event => {
          if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          if (lightbox.loadAndOpen(index)) event.preventDefault();
        });
      });
    });
  });
}
