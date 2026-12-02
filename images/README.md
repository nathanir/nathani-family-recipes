# Cookbook Images

Drop your own food photos into this folder!

## Swapping a Reference Photo with Your Own
1. Save your photo here (for example: `images/korma.jpg` or `images/sweet-potato-chaat.jpg`).
2. Open the recipe file in `recipes/` and update two lines at the top:
   ```yaml
   image: images/korma.jpg
   image_is_reference: false
   image_credit: Photo by Rajesh
   ```
3. Run `python build.py` (or ask me to update it for you), then refresh `index.html`.
