#!/usr/bin/env python3
"""Macht aus Hintergrund (RGB, 300 dpi) und Vektorebene (RGB-PDF) die druckfertige CMYK-Datei.
Aufruf: druck.py <Arbeitsordner> <CMYK-Profil.icc> <Ziel.pdf>   (Pillow, pikepdf, numpy)"""
import sys,re,io,datetime
import numpy as np, pikepdf
from PIL import Image,ImageCms
from pikepdf import Name,Dictionary,Array,Stream
arb,icc,ziel=sys.argv[1:4]
MM=72/25.4
# Feste Druckfarben je Bildschirmfarbe: Text in möglichst wenigen Kanälen, Schwarz nur in K
FARBE={"000000":(0,0,0,1),"1d2620":(0,0,0,1),"1d2621":(0,0,0,1),"ffffff":(0,0,0,0),"f4f1e8":(0,0,.06,0),"dfe0d6":(0,0,.08,.1),
"e4cc91":(.06,.16,.5,0),"775614":(0,.36,1,.56),"8d7a4c":(.1,.24,.62,.4),"c5a765":(.12,.28,.68,.1),"c8302c":(.1,.95,.88,.02),
"159447":(.86,.06,.95,.02),"d63b35":(.05,.9,.8,0),"1c2720":(.7,.5,.65,.75),"c5c9c4":(.05,.02,.08,.2)}
rgb={tuple(int(k[i:i+2],16)/255 for i in(0,2,4)):v for k,v in FARBE.items()}
def cmyk(c):
    k,v=min(rgb.items(),key=lambda t:max(abs(a-b) for a,b in zip(t[0],c)))
    if max(abs(a-b) for a,b in zip(k,c))>.004: raise SystemExit(f"Farbe ohne Druckwert: {c}")
    return v
profil=open(icc,"rb").read()
um=ImageCms.buildTransform(ImageCms.createProfile("sRGB"),io.BytesIO(profil),"RGB","CMYK",renderingIntent=ImageCms.Intent.RELATIVE_COLORIMETRIC,flags=ImageCms.Flags.BLACKPOINTCOMPENSATION)
neu=pikepdf.new()
oi=Stream(neu,profil,N=4,Alternate=Name.DeviceCMYK)
bericht=[]
for n in("aussen","innen"):
    im=Image.open(f"{arb}/{n}-bg.png").convert("RGB").crop((0,0,5032,3579))
    a=np.asarray(im,dtype=np.float32)
    if n=="aussen": a=a+np.random.default_rng(1).normal(0,1.1,a.shape[:2])[...,None]  # feines Korn gegen Streifen im Verlauf
    im=ImageCms.applyTransform(Image.fromarray(a.clip(0,255).astype("uint8")),um)
    auftrag=np.asarray(im,dtype=np.float32).sum(2)/2.55
    b=io.BytesIO(); im.save(b,"JPEG",quality=93,subsampling=0,dpi=(300,300))
    q=pikepdf.open(f"{arb}/{n}-fg.pdf"); assert len(q.pages)==1
    neu.pages.append(q.pages[0]); s=neu.pages[-1]
    B,H=426*MM,303*MM; versatz=H-float(s.mediabox[3])  # Chromium rundet die Seitenhöhe auf ganze Pixel
    s.mediabox=Array([0,0,round(B,3),round(H,3)]); s.obj.BleedBox=s.obj.CropBox=s.mediabox
    s.obj.TrimBox=Array([round(3*MM,3),round(3*MM,3),round(423*MM,3),round(300*MM,3)])
    for k in("/Group","/StructParents","/Tabs","/Annots"):
        if k in s.obj: del s.obj[k]
    # JPEG-CMYK aus Pillow ist invertiert (Adobe), daher Decode umgekehrt
    x=Stream(neu,b.getvalue(),Type=Name.XObject,Subtype=Name.Image,Width=im.width,Height=im.height,ColorSpace=Name.DeviceCMYK,BitsPerComponent=8,Filter=Name.DCTDecode,Decode=Array([1,0]*4))
    res=s.obj.Resources
    if "/XObject" not in res: res.XObject=Dictionary()
    assert not len(res.XObject), "Vektorebene enthält Bilder"
    res.XObject.Hg=neu.make_indirect(x)
    gs=res.get("/ExtGState",Dictionary())
    for k,g in gs.items(): assert float(g.get("/ca",1))==1 and float(g.get("/CA",1))==1 and g.get("/SMask",Name.None_)==Name.None_, "Transparenz gefunden"
    res.ExtGState=Dictionary(gs); res.ExtGState.UeAn=Dictionary(OP=True,op=True,OPM=1); res.ExtGState.UeAus=Dictionary(OP=False,op=False,OPM=0)
    neuops=[]
    for ops,op in pikepdf.parse_content_stream(s):
        o=str(op)
        if o in("rg","RG","g","G"):
            c=[float(v) for v in ops]; c=c*3 if len(c)==1 else c
            v=cmyk(c); neuops.append(([Name.UeAn if v==(0,0,0,1) else Name.UeAus],pikepdf.Operator("gs")))
            neuops.append(([round(z,3) for z in v],pikepdf.Operator("K" if o in("RG","G") else "k")))
        elif o in("sc","scn","SC","SCN","cs","CS","sh"): raise SystemExit("unerwarteter Farbbefehl "+o)
        elif o in("BDC","BMC","EMC"): continue
        else: neuops.append((ops,op))
    kopf=f"q {B:.3f} 0 0 {H:.3f} 0 0 cm /Hg Do Q q 1 0 0 1 0 {versatz:.4f} cm 0 0 0 1 k 0 0 0 1 K\n".encode()
    s.obj.Contents=Stream(neu,kopf+pikepdf.unparse_content_stream(neuops)+b"\nQ")
    bericht.append(f"{n}: Hintergrund {im.width}x{im.height} px = {im.width/426*25.4:.1f} dpi, Farbauftrag max {auftrag.max():.0f} %")
jetzt=datetime.datetime.now(datetime.timezone.utc)
neu.Root.OutputIntents=Array([Dictionary(Type=Name.OutputIntent,S=Name.GTS_PDFX,OutputConditionIdentifier="FOGRA51",OutputCondition="PSO Coated v3",RegistryName="http://www.color.org",Info="PSO Coated v3 (FOGRA51)",DestOutputProfile=neu.make_indirect(oi))])
with neu.open_metadata(set_pikepdf_as_editor=False) as m:
    m["dc:title"]="Pizzeria Italia Augustfehn - Flyer mit Speisekarte"; m["pdfxid:GTS_PDFXVersion"]="PDF/X-4"
    m["pdf:Trapped"]="False"; m["xmp:CreateDate"]=m["xmp:ModifyDate"]=m["xmp:MetadataDate"]=jetzt.strftime("%Y-%m-%dT%H:%M:%SZ")
    m["xmpMM:DocumentID"]="uuid:pizzeria-italia-flyer"; m["xmpMM:VersionID"]="1"; m["xmpMM:RenditionClass"]="default"
neu.docinfo["/Trapped"]=Name("/False"); neu.docinfo["/Title"]="Pizzeria Italia Augustfehn - Flyer mit Speisekarte"
for k in("/CreationDate","/ModDate"): neu.docinfo[k]=jetzt.strftime("D:%Y%m%d%H%M%S+00'00'")
neu.remove_unreferenced_resources()
neu.save(ziel,min_version="1.6",force_version="1.6",compress_streams=True,deterministic_id=True)
print("\n".join(bericht))
