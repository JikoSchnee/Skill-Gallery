exec(open('/private/tmp/check-xray.py').read().split("for tag")[0])
for i,tag in enumerate(['a','i','u','e','o']):
 weights=[0]*5;weights[i]=1
 raw=js(f'window.renderMorph({weights},0)');assert raw
 Path(f'/private/tmp/morph-{tag}.jpg').write_bytes(base64.b64decode(raw.split(',')[1]))
