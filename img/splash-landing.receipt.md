# Receipt: img/splash-landing.webp

Made 2026-12-18 with local, open-weight models on our own laptop (nothing sent to a service). Licence of the picture: CC BY 4.0
(`LICENSE-CONTENT.md`), "plant-sim by OdinKral". It shows an invented campus; it is not a picture of any real place.

1. **Base picture** (Z-Image-Turbo, seed 1007, 512 px), prompt:
   "A friendly imaginary small college campus, low brick and glass buildings around a green lawn, glowing blue and orange pipes and a
   field of ground-loop boreholes beneath the lawn shown as a cutaway, ribbons of warm and cool light flowing between buildings, a quiet
   balanced calm mood, at dawn, pink and gold light, side cross-section view showing underground, painterly gouache illustration,
   visible brush texture, warm paper grain, palette of teal, copper and warm cream, no text, no people"
2. **Edit** (FLUX.2 klein 4B, seed 1007, the base picture as the reference), instruction:
   "remove the pipes above ground and glowing stream on the lawn; underground show only a neat row of vertical boreholes with thin
   U-loops and one pair of straight horizontal headers (blue and orange) to one building; soft warm-to-cool colour gradient in the soil"
3. **Web version**: cropped to 16:10 (512x320 from the top-left, 135 px down), resized to 1024x640 (Lanczos), WebP quality 82 (41 KB).

Tools: artgen / stable-diffusion.cpp (MIT); Z-Image-Turbo GGUF, FLUX.2 klein 4B GGUF, Qwen3-4B text encoders (all Apache-2.0). No
non-commercial weights. Full records (seeds, timings, model files): the two `.json` sidecars kept privately with the originals
(`a-friendly-imaginary-small-college-campu-s1007.*` and
`remove-the-pipes-above-ground-and-glowin-s1007.*`).

Picked by the owner on 2026-12-19 as "good for now", an iteration (a better round is planned).
