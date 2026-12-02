# Nathani Family Recipes — Family Heirloom Cookbook

Your searchable, stratified, interactive personal cookbook of tried-and-tested recipes.

## Opening the Cookbook
Simply double-click **`index.html`** to open the full interactive cookbook in Chrome, Edge, or any browser — no server or internet connection required.

## What's Inside
- **Live Search & Faceted Filters:** Search across titles, ingredients, steps, spices, and notes. Filter by **Veg**, **Non-Veg (NV)**, **Jain**, **Jain-Adaptable**, **Vegan**, **Gluten-Free**, **Meals vs. Prep & Pantry**, **Cuisine**, **Category**, **Time**, **Spice Level**, and **Tags**.
- **Stratified Table of Contents:** Organized first by **Cuisine**, then split into **Meals & Courses** and **Prep & Pantry Foundations** (both inside the web app and in `TABLE_OF_CONTENTS.md`).
- **Complete Index:** A–Z Recipe Index, Key Ingredient Index ("what can I make with sweet potato or cashews?"), and Dietary & Tag Index (both in-app and in `INDEX.md`).
- **Kitchen Bells & Whistles:**
  - Serving size scaler (`0.5×` to `3×`) with smart fraction formatting
  - Metric ↔ US unit converter
  - Interactive ingredient checklists & Jain swap toggle
  - Built-in multi-timers right inside method steps (with chime!)
  - Full-screen **Cook Mode** & Kitchen Dark Mode
  - Multi-recipe **Shopping List** drawer
  - **Tried & Tested Kitchen Log**
  - Clean **Print / Save as PDF** layout

## Adding or Updating a Recipe
1. Copy `recipes/_TEMPLATE.md` to `recipes/<recipe-slug>.md` (or use the **+ New** button inside the web app to draft and download a `.md` file).
2. Drop any food photos into `images/` and set `image: images/your-photo.jpg` and `image_is_reference: false`.
3. Run:
   ```powershell
   python build.py
   ```
   This refreshes `data/recipes.js`, `TABLE_OF_CONTENTS.md`, and `INDEX.md`. Then refresh `index.html`.
