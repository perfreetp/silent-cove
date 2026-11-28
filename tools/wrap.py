import sys, io
src = open(sys.argv[1], encoding='utf-8').read()
head = """<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<style>
:root{color-scheme:light;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);padding-left:env(safe-area-inset-left);padding-right:env(safe-area-inset-right)}
html,body{margin:0;padding:0;height:100%}
body{font-family:system-ui,sans-serif;font-size:14px}
img{max-width:100%}
[hidden]{display:none!important}
</style>
</head><body>
"""
tail = "\n</body></html>\n"
open(sys.argv[2],'w',encoding='utf-8').write(head+src+tail)
print("wrote", sys.argv[2])
