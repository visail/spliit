"""Coordinates for the synthetic image on the disposable English AOSP picker."""
import re
import sys
import xml.etree.ElementTree as ET

root = ET.parse(sys.argv[1])
for node in root.iter("node"):
    a = node.attrib
    if a["resource-id"]=="android:id/aerr_wait" and a["text"]=="Wait":
        x,y,r,b=map(int,re.findall(r"\d+",a["bounds"]))
        print((x+r)//2,(y+b)//2)
        break
    if "documentsui" in a.get("package","") and ("fixture" in (a["text"]+a["content-desc"]).lower() or a["resource-id"].endswith(":id/icon_thumb")):
        x,y,r,b = map(int,re.findall(r"\d+",a["bounds"]))
        print((x+r)//2,(y+b)//2)
        break
