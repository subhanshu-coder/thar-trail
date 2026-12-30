#!/usr/bin/env python3
"""Download the public Copernicus GLO-30 COG tile that covers Jaisalmer."""
from pathlib import Path
from urllib.request import urlopen
import sys

TILE='Copernicus_DSM_COG_10_N26_00_E070_00_DEM'
URL=f'https://copernicus-dem-30m.s3.amazonaws.com/{TILE}/{TILE}.tif'
def main():
    output=Path(sys.argv[1] if len(sys.argv)>1 else f'work/{TILE}.tif'); output.parent.mkdir(parents=True,exist_ok=True)
    if output.exists(): print(f'Using existing DEM: {output}'); return
    with urlopen(URL) as response, output.open('wb') as target:
        total=int(response.headers.get('Content-Length','0')); done=0
        while True:
            chunk=response.read(1024*1024)
            if not chunk: break
            target.write(chunk); done+=len(chunk)
            if total: print(f'\rDownloaded {done/total:.0%}',end='',flush=True)
    print(f'\nDownloaded Copernicus GLO-30: {output}')
if __name__=='__main__': main()
