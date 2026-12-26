26 Innsbruck - Schlosspark Ambras
=================================

Place    Schlosspark Ambras, Innsbruck: castle park with a gorge
Source   Land Tirol, laser scanning mosaic 0.5 m; Land Tirol building outlines with height
Licence  CC BY 4.0; Land Tirol asks to be told where applications using the data are found
Credit   Datenquelle: Land Tirol - data.tirol.gv.at
Heights  EPSG:5778 per the data.gv.at record
Date     flown 2020; building layer of 2026

Rasters
Schlosspark Ambras - ground - 0.5 m - 2020.tif
    1700 x 1300 cells of 0.5 m, EPSG:31254, E 82899.75 to 83749.75, N 235599.75 to 236249.75
    middle 47.2569, 11.4339; local origin (south-west corner) E 82899.75 N 235599.75
    SHA-256 056916de75fdce99e8d1b3efbb6a8a5c61353bb8f309d6596540c283e089c5bd
Schlosspark Ambras - surface - 0.5 m - 2020.tif
    1700 x 1300 cells of 0.5 m, EPSG:31254, E 82899.75 to 83749.75, N 235599.75 to 236249.75
    middle 47.2569, 11.4339; local origin (south-west corner) E 82899.75 N 235599.75
    SHA-256 2b4f29d0c8fb612dbcedf0b23538bff5d46ce6db1200e7e73595f77d983d5ed9

Separate objects
Schlosspark Ambras - buildings.geojson
    SHA-256 ca6e43abdd42380adaeb4845ba30b7bdd40e7fba6193e8fb1fcaa392424a91e8
Schlosspark Ambras - buildings.glb
    SHA-256 1aa1e881026290d40ef444f3b62b7d6ba4252f4c7eae5e826df4f82e46fd630a
Schlosspark Ambras - terrain.glb
    SHA-256 3b2568b9584c150c5fc5bdacf83dd5d2e0a071ed243acb8b0ac91ba23b372d56
Schlosspark Ambras - trees.geojson
    SHA-256 bc27746bf904f1a63a6610a7819fb2ccc93a735129ca067af6af96aba5d9c232
Schlosspark Ambras - trees.glb
    SHA-256 6473dbaf2716baf752ff02ebb10e06ce3b1233e1ce4b538d3d317f64f8f61248

The .geojson files hold world coordinates (EPSG:31254). The three .glb files share ONE local origin:
    E 82899.75  N 235599.75  height 0.00
Add it in double precision to come back to world coordinates. Metres, Y up (the glTF rule).
One object per building and per tree; the object name carries the id of the .geojson.
Every tree and building says where each value comes from: registered (the source's value), derived (measured from surface minus ground) or missing (left empty, no object in the .glb).

Known faults and limits
- Buildings are simple blocks to the provider's median roof height (no roof shape).
- No open tree register was found: all trees are derived, without species.
- Trees marked derived come from surface minus ground: one tree per local crown maximum. Poles, masts, cranes or parts of bridges can be among them; trees under a larger crown are missed. Not checked against a field count.

Originals
original\ holds the files as received; original - record.json lists the address, size, SHA-256 and time of each.
Made with the scripts in tools\ of this project (Digital Landscapes).
