/**
 * Vision Helper (Privasi Ketat):
 * Mengambil 1 frame kamera di RAM, mengecilkan ke maks 512px JPEG (~30-50 KB),
 * dan langsung menghentikan stream kamera. Tidak pernah menyimpan gambar ke disk.
 */
export async function captureSingleCameraFrame(maxDim = 512): Promise<string> {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  });

  try {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();

    const w = video.videoWidth || 640;
    const h = video.videoHeight || 480;
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    return canvas.toDataURL('image/jpeg', 0.78);
  } finally {
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }
}
