import json,re,unicodedata,pathlib
from urllib.parse import unquote
root=pathlib.Path(__file__).resolve().parents[1];catalog=json.load(open(root/'dist/data/catalog.json'));mapping=json.load(open(root/'catalogue/scans/pokecardex-set-map.json'));pages=json.load(open(root/'catalogue/scans/pokecardex-pages.json'))
def name(s):
 s=s.replace('☆','Star').replace('◇','Prisme')
 s=s.replace('Electrik','Électrique').replace('Obscurité','Obscur').replace('Prof.','Professeur').replace('Carchacrock','Carchacrok').replace('Marcracrin','Marcacrin').replace('Nostenfert','Nostenfer').replace('Balle rapide','Rapide Ball').replace('Armored Mewtwo','Mewtwo en Armure').replace('Et voila les','Et voilà la').replace('Sulfura,','Sulfura et').replace('Deuxmiaou','Mewtwo')
 s=re.sub(r' LV\.\d+', '',s)
 return re.sub('[^a-z0-9]','',unicodedata.normalize('NFD',s).encode('ascii','ignore').decode().lower()).replace('exespecesdelta','ex').replace('pokemon','')
def num(s):
 s=unquote(s).split('/')[0].upper();return re.sub(r'^([A-Z]*)(0+)(\d+)$',r'\1\3',s)
parsed={}
for p in pages:
 rows=[]
 for line in p['text'].splitlines():
  m=re.match(r'L\d+:\s+\*\s+(?:【\d+†)?([^】\n]+)',line)
  if not m:continue
  bits=m[1].split(' ',1)
  if len(bits)!=2:continue
  rows.append({'number':bits[0],'name':bits[1],'imageNumber':len(rows)+1})
 parsed[p['index']]=rows
indexmap={p['url'].rstrip(':'):p['index'] for p in pages}
matched=[];unmatched=[]
corrections=json.loads((root/'catalogue/card-corrections.json').read_text())
for c in catalog['cards']:
 if c.get('image') or c.get('lang')=='ja':continue
 c.update(corrections.get(c['id'],{}))
 mp=mapping[c['setId']];source=mp['source'].rstrip(':');code=mp['code'].rstrip(':');rows=parsed.get(indexmap.get(source),[])
 if c['setId']=='30th-c':rows=rows[158:188]
 elif c['setId']=='cel25cc':rows=rows[25:]
 elif c['setId']=='exu':rows=rows[117:]
 elif c['setId']=='sma':rows=rows[69:]
 elif c['setId']=='swsh4.5sv':rows=rows[73:]
 elif c['setId'].endswith('tg'):rows=[x for x in rows if x['number'].startswith('TG')]
 elif c['setId']=='swsh12.5gg':rows=[x for x in rows if x['number'].startswith('GG')]
 names=[r for r in rows if name(r['name'])==name(c['name'])]
 both=[r for r in names if num(r['number'])==num(c['localId'])]
 chosen=both[0] if len(both)==1 else names[0] if len(names)==1 and c['setId'] in ['30th-c','cel25cc'] else None
 if not chosen and c['setId']=='30th-c':
  partial=[r for r in rows if name(r['name']).startswith(name(c['name']))]
  if len(partial)==1:chosen=partial[0]
 if not chosen:
  same=[r for r in rows if num(r['number'])==num(c['localId'])]
  if len(same)==1 and name(same[0]['name']).startswith(name(c['name'])) and len(name(c['name']))>=4:chosen=same[0]
 if chosen:
  matched.append({'id':c['id'],'setId':c['setId'],'localId':c['localId'],'name':c['name'],'matchedName':chosen['name'],'matchedNumber':chosen['number'],'url':f"https://pokecardex-scans.b-cdn.net/sets/{code}/FR/{chosen['imageNumber']+(30 if c['setId']=='tk-hs-r' else 0)}.jpg?class=hd",'source':source,'method':'number-and-name' if both else 'unique-name-in-matched-set'})
 else:unmatched.append(c)
(root/'catalogue/scans/scan-candidates.json').write_text(json.dumps(matched,ensure_ascii=False,indent=2));(root/'catalogue/scans/scan-unmatched.json').write_text(json.dumps(unmatched,ensure_ascii=False,indent=2));print('MATCHED',len(matched),'UNMATCHED',len(unmatched))
from collections import Counter
print(Counter(x['setId'] for x in unmatched))
