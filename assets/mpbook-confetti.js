export function celebrateVideoUpload() {
  const box = document.createElement("div");
  box.textContent = "🎊 ভিডিও আপলোড সফল হয়েছে! 🎉";
  box.style.cssText = `
    position:fixed;top:40%;left:50%;
    transform:translate(-50%,-50%);
    z-index:99999;background:#15243a;
    color:#f5c85b;padding:20px;
    border-radius:16px;font-size:20px;
    text-align:center;box-shadow:0 0 25px #f5c85b;
  `;
  document.body.appendChild(box);

  for (let i = 0; i < 45; i++) {
    const piece = document.createElement("span");
    piece.textContent = ["🎉","🎊","✨","💛"][i % 4];
    piece.style.cssText = `
      position:fixed;left:${Math.random()*100}%;
      top:-30px;font-size:24px;z-index:99998;
      transition:transform 2s linear,opacity 2s;
    `;
    document.body.appendChild(piece);
    requestAnimationFrame(() => {
      piece.style.transform = `translateY(${window.innerHeight+60}px) rotate(${Math.random()*720}deg)`;
      piece.style.opacity = "0";
    });
    setTimeout(() => piece.remove(), 2200);
  }

  setTimeout(() => box.remove(), 3000);
}