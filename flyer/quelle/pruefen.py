#!/usr/bin/env python3
"""Vergleicht den Text im fertigen PDF mit inhalt.json und prüft Druckdaten und QR-Code.
Aufruf: pruefen.py <flyer.pdf> <vorschau-aussen.jpg>   (pymupdf, pikepdf, opencv-python-headless, zxing-cpp)"""
import sys,json,re,pathlib,pymupdf,pikepdf,cv2,zxingcpp
pdf,vor=sys.argv[1:3]; D=json.load(open(pathlib.Path(__file__).parent/"inhalt.json")); K=D["kopf"]; fehler=[]
n=lambda s:re.sub(r"\s+","",s)
ohne=lambda s:n(re.sub(r"\[([^\]]+)\]",r"\1",s))
doc=pymupdf.open(pdf); MM=72/25.4
# Zeichen je Spalte zeilenweise ordnen; Hochgestelltes gehört zur Grundlinie darunter
spalten=[]
for q in doc:
    z=[(c["c"],c["origin"][0],c["origin"][1],sp["size"]) for b in q.get_text("rawdict")["blocks"] for l in b.get("lines",[]) for sp in l["spans"] for c in sp["chars"] if c["c"].strip()]
    for i in range(4):
        l,r=(10+105*i)*MM-1,(10+105*i+91)*MM+7; t=[c for c in z if l<=c[1]<r]
        gr=sorted({round(c[2],1) for c in t if c[3]>6.2}); zeilen={}
        for c in t:
            y=round(c[2],1); y=y if c[3]>6.2 else min((g for g in gr if 0<=g-y<6),default=y)
            y=next((g for g in zeilen if abs(g-y)<1),y); zeilen.setdefault(y,[]).append(c)
        spalten.append((l,[sorted(zeilen[y],key=lambda c:c[1]) for y in sorted(zeilen)]))
flaeche="|".join("".join(c[0] for k in zz for c in k) for _,zz in spalten)+"|"+"|".join(n(q.get_text()) for q in doc)
def felder():
    out={}
    for l,zz in spalten:
        nr=None
        for k in zz:
            kopf="".join(c[0] for c in k if c[1]<l+7*MM+1 and c[3]<8); start=k[0][1]<l+3
            if start: nr=kopf if re.fullmatch(r"\d{1,3}",kopf) else None
            if not nr: continue
            t=k[len(kopf):] if start else k; preis=[c for c in t if start and c[3]>8 and c[1]>l+60*MM and c[0] in "0123456789,"]
            e=out.setdefault(nr,["",""]); e[0]+="".join(c[0] for c in t if c not in preis); e[1]+="".join(c[0] for c in preis)
    return out
F=felder(); anzahl=preise=0
for k in D["karte"]:
    if n(k["name"]+k["zusatz"]) not in flaeche: fehler.append("Kategorie "+k["name"])
    for h in k["hinweis"]:
        if ohne(h) not in flaeche: fehler.append("Hinweis "+h)
    for nr,name,d,*p in k["gerichte"]:
        t=F.pop(nr,None)
        if not t: fehler.append(nr+" fehlt"); continue
        ist=tuple(t)
        if ist!=(ohne(name+d),"".join(p)): fehler.append(f"{nr}: {ist} statt {ohne(name+d)} {p}")
        anzahl+=1; preise+=len(p)
if F: fehler.append(f"Überzählige Nummern: {list(F)}")
for key,v in K.items():
    for t in ([x for w in v for x in [w["titel"],*w["zeilen"]]] if key=="wege" else [v] if isinstance(v,str) else [x for z in v for x in ([z] if isinstance(z,str) else [y for q in z for y in ([q] if isinstance(q,str) else q)])]):
        if n(t) not in flaeche: fehler.append(f"{key}: {t}")
# Zeilenpaare müssen auch zusammen stehen: Tag mit Uhrzeit, Ort mit Betrag, Größe je Pizzaspalte
for k,v in K["oeffnung"]+K["lieferung"]: 
    if n(k+v) not in flaeche: fehler.append(f"{k} {v}")
for orte,preis in K["lieferkosten"]:
    if n("".join(orte)+preis) not in flaeche: fehler.append(f"Lieferkosten {orte}")
for g,cm in K["groessen"]:
    if "".join(n(q.get_text()) for q in doc).count(n(g+cm))!=2: fehler.append(f"Größe {g} {cm}")
for alt in("Ab 35","Getränkeflasche","01.01.24","Umkreis","20,00 €","25,00 €","Ruhetag","+2,00","italia-augustfehn.de"):
    if n(alt) in flaeche: fehler.append("Alter Hinweis noch da: "+alt)
for key in("zusatzstoffe","allergene"):
    if n(D[key]) not in flaeche: fehler.append(key)
print(f"Inhalt: {len(D['karte'])} Kategorien, {anzahl} Gerichte, {preise} Preise geprüft")
# Druckdaten
q=pikepdf.open(pdf); assert len(q.pages)==2
for i,s in enumerate(q.pages):
    m,t=[[float(x)/MM for x in s.obj[b]] for b in("/MediaBox","/TrimBox")]
    im=s.obj.Resources.XObject.Hg; f=[x.DescendantFonts[0].FontDescriptor for x in s.obj.Resources.Font.values()]
    ops={str(o) for _,o in pikepdf.parse_content_stream(s)}
    if ops&{"rg","RG","g","G","sh","scn","SCN"}: fehler.append("Farben außerhalb CMYK")
    if str(im.ColorSpace)!="/DeviceCMYK" or not all("/FontFile2" in x for x in f): fehler.append("Bildfarbraum oder Schrift")
    print(f"Seite {i+1}: {m[2]:.1f} x {m[3]:.1f} mm, Endformat {t[2]-t[0]:.1f} x {t[3]-t[1]:.1f} mm, Beschnitt {t[0]:.2f}/{t[1]:.2f} mm, {int(im.Width)/m[2]*25.4:.0f} dpi, {im.ColorSpace}, Schriften eingebettet: {len(f)}")
print("Ausgabeprofil:",q.Root.OutputIntents[0].Info)
# Beide QR-Codes einzeln in mehreren Größen lesen: links App, rechts Bestellseite
b=cv2.imread(vor); mm=b.shape[1]/420
for i,w in enumerate(K["wege"]):
    x=323+45.5*i; aus=b[int(151.8*mm):int(186.6*mm),int(x*mm):int((x+45.5)*mm)]
    for z in(1,.5,.25):
        klein=cv2.resize(aus,None,fx=z,fy=z,interpolation=cv2.INTER_AREA)
        r=[cv2.QRCodeDetector().detectAndDecode(klein)[0],*[x.text for x in zxingcpp.read_barcodes(klein)]]; print(f"QR „{w['titel']}“ bei {300*z:.0f} dpi (OpenCV, ZXing):",r)
        if r!=[w["adresse"]]*2: fehler.append(f"QR {w['titel']} bei {300*z:.0f} dpi")
print("\n".join(["FEHLER:"]+fehler) if fehler else "Alles in Ordnung"); sys.exit(bool(fehler))
