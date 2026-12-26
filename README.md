# DL Sun Analysis

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25661501.svg)](https://doi.org/10.5281/zenodo.25661501)

**Sun, wind and how warm a place feels, for the design of outdoor space.** Pick a square, a street or a park on a map; the tool fetches the
ground, the houses and the trees and shows where the sun falls through the year, where the wind is weak, and where people feel comfortable.
Made for landscape architects, architects, communities and city halls.

![Comfort on the main square of Lienz, Austria: how warm it feels on a July afternoon](docs/comfort%20-%20Lienz.jpg)

*Hauptplatz, Lienz (Austria), July, 14:00 to 15:00: how warm it feels. Ground: Land Tirol, data.tirol.gv.at (CC BY 4.0). Houses: © OpenStreetMap contributors,
Overture Maps Foundation. Weather data by Open-Meteo.com (CC BY 4.0).*

**Version 0.1.0 is an early version.** Read "Limits" before a decision rests on it.

## What it does

- **A place from the map:** by name, then a click into a square, park or street, or a frame drawn by hand. Or your own terrain as a GeoTIFF, and your own design as OBJ, STL or GLB.
- **Sun:** shadow at any moment, sun hours of a day or the year, open sky, energy in kWh/m², with the mountains around counted.
- **Wind:** the speed where people sit, for one direction or a month's usual winds.
- **Comfort:** the felt temperature (Universal Thermal Climate Index, UTCI) for a month and hour, or the comfortable hours of a day.
- **Ground materials:** 15 kinds, drawn as areas; they count in Comfort.
- **To Blender and back,** with the day's sun animated, if Blender is installed.

"Explain" in the tool lists every method, its source, and how far it was checked.

## Start it

Needs Python 3 (nothing else to install) and a browser with WebGL 2.

- **Windows:** double-click `start.bat`.
- **Other systems** (not tested): `python3 web/serve.py --open`

Do not open `web/index.html` by double-clicking: browsers do not load such pages from a file.

## What is sent where

Your own files stay on your computer. When you ask for a place, your browser asks these services directly, each only for its part:

| Service | Receives | For | Terms |
|---|---|---|---|
| OpenStreetMap (map tiles, Nominatim) | the map view, the name searched | the map, the search | © OpenStreetMap contributors, ODbL; light use only |
| Overture Maps | the tiles around the place | houses, trees, streets | mostly ODbL |
| Land Tirol, swisstopo, PDOK (Netherlands), Kartverket (Norway), USGS | the frame | ground, roofs, trees, aerial photo | see NOTICE |
| Terrain tiles on Amazon | the tiles around | ground elsewhere, mountains | see NOTICE |
| Open-Meteo | the position, rounded to 0.1 degrees | clouds, wind, Comfort | CC BY 4.0; **the free service is for non-commercial use only** |

**If you use the tool in paid work,** Open-Meteo asks for a paid plan. **Overture's ready-made tiles** are meant for looking at data, not for services: they can change at any time, and
then houses and streets will be missing until the tool is updated. For these two reasons there is no hosted version yet.

## Limits

- **Comfort has never been checked by measurement at a real place.** Use it to compare places and designs, not for the exact degree.
- Fitted roofs look clean but lie 0.10 to 0.13 m further from the measured roofs than the unfitted ones, with up to a third more wrong shadow (two quarters of Lucerne).
- Measured roofs and trees only in Tirol, Switzerland, the Netherlands and Norway. Elsewhere houses are blocks, often 2 to 4 m too low or high, and trees are 8 m.
- Light through tree crowns and their drag on the wind are speculative.
- Gardens between dense houses: 18 of 31 were found from the aerial photo; the others count as asphalt.
- Picking a space found the right one in 8 of 10 cases.
- "Thrown back" light (off by default) was 2 to 9 times too much on street floors and north walls.
- Tested on one computer, in Chromium browsers, not on a phone.

## What is in here

`web/` the page and its small server; `core/js/` the methods; `core/python/` the same methods as a reference (numpy); `core/vectors/` the numbers that hold both together;
`blender/` the exchange with Blender; `tools/` the maker of the clock table. Check: `node core/js/tests/selftest.mjs`

## Cite

Ihle, M.-E. (2026). *DL Sun Analysis* (version 0.1.0) [Software]. Digital Landscapes. https://doi.org/10.5281/zenodo.25661501

## Licence

Apache-2.0 (`LICENSE`); `blender/exchange.py` is GPL-3.0-or-later (`LICENSE-GPL-3.0 (blender).txt`). Fonts, sample data and outside sources: `NOTICE`.

Developed by Digital Landscapes with AI assistance. https://digital-landscapes.com
