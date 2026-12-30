#!/usr/bin/env python3
"""Convert the Jaisalmer Copernicus GLO-30 tile into seam-sharing game tiles.

Usage: python scripts/convert_dem.py [input.tif] [output_dir]
Requires rasterio and numpy. Output is UTM 42N metres, float32 heights, 30 m samples.
"""
import json, math, sys
from pathlib import Path
import numpy as np
import rasterio
from rasterio.warp import calculate_default_transform, reproject, Resampling, transform

FORT=(26.912936,70.912508)
ANCHORS=[FORT,(26.87000,70.78500),(26.82972,70.50694)]
def main():
    if len(sys.argv)<2: raise SystemExit('Provide the Copernicus GLO-30 GeoTIFF downloaded by scripts/download_dem.py.')
    source=Path(sys.argv[1]); out=Path(sys.argv[2] if len(sys.argv)>2 else 'public/terrain'); out.mkdir(parents=True,exist_ok=True)
    dst_crs='EPSG:32642'
    with rasterio.open(source) as src:
        if src.crs is None: raise SystemExit('DEM has no CRS')
        dst_transform,w,h=calculate_default_transform(src.crs,dst_crs,src.width,src.height,*src.bounds,resolution=30)
        raster=np.empty((h,w),dtype=np.float32)
        reproject(rasterio.band(src,1),raster,src_transform=src.transform,src_crs=src.crs,dst_transform=dst_transform,dst_crs=dst_crs,resampling=Resampling.bilinear)
    projected=[]
    for lat,lon in ANCHORS:
        xs,ys=transform('EPSG:4326',dst_crs,[lon],[lat]); projected.append((xs[0],ys[0]))
    origin_x,origin_y=projected[0]; margin=1200
    left=min(x for x,y in projected)-margin; right=max(x for x,y in projected)+margin
    bottom=min(y for x,y in projected)-margin; top=max(y for x,y in projected)+margin
    col0=max(0,int(math.floor((left-dst_transform.c)/30))); col1=min(w,int(math.ceil((right-dst_transform.c)/30)))
    row0=max(0,int(math.floor((dst_transform.f-top)/30))); row1=min(h,int(math.ceil((dst_transform.f-bottom)/30)))
    crop=raster[row0:row1,col0:col1]; tile_cells=40
    origin_col=int(round((origin_x-dst_transform.c)/30))-col0
    origin_row=int(round((dst_transform.f-origin_y)/30))-row0
    origin_elevation=float(crop[origin_row,origin_col])
    manifest={'source':'Copernicus DEM GLO-30','crs':dst_crs,'originLat':FORT[0],'originLon':FORT[1],'originEastingM':origin_x,'originNorthingM':origin_y,'originElevation':origin_elevation,'sampleSpacingM':30,'tileSizeM':tile_cells*30,'tiles':[]}
    for y0 in range(0,crop.shape[0]-1,tile_cells):
        for x0 in range(0,crop.shape[1]-1,tile_cells):
            tile=crop[y0:min(y0+tile_cells+1,crop.shape[0]),x0:min(x0+tile_cells+1,crop.shape[1])]
            if min(tile.shape)<2: continue
            name=f'tile_{y0//tile_cells:03}_{x0//tile_cells:03}.f32'; tile.astype('<f4').tofile(out/name)
            world_x=dst_transform.c+(col0+x0)*30-origin_x
            world_z=origin_y-(dst_transform.f-(row0+y0)*30)
            manifest['tiles'].append({'file':name,'x':world_x,'z':world_z,'cols':int(tile.shape[1]),'rows':int(tile.shape[0]),'min':float(np.nanmin(tile)),'max':float(np.nanmax(tile))})
    (out/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf8')
    print(f"Wrote {len(manifest['tiles'])} seam-sharing tiles covering {crop.shape[1]}×{crop.shape[0]} samples at 30 m to {out}.")
if __name__=='__main__': main()
