import json,urllib.request,time,concurrent.futures,pathlib,datetime
src=pathlib.Path(__file__).resolve().parent;root=src.parent/'dist/data';(src/'sets').mkdir(parents=True,exist_ok=True)
def fetch(path):
 for attempt in range(3):
  try:
   with urllib.request.urlopen('https://api.tcgdex.net/v2/fr/'+path,timeout=35) as r:return json.load(r)
  except Exception:
   if attempt==2:raise
   time.sleep(1+attempt)
sets=fetch('sets'); failures=[]
def one(s):
 p=src/'sets'/f"{s['id']}.json"
 if p.exists():return json.loads(p.read_text())
 d=fetch('sets/'+s['id']);p.write_text(json.dumps(d,ensure_ascii=False,separators=(',',':')));return d
allsets=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
 futures={pool.submit(one,s):s for s in sets}
 for f in concurrent.futures.as_completed(futures):
  try:allsets.append(f.result())
  except Exception as e:failures.append({'id':futures[f]['id'],'error':str(e)})
  if (len(allsets)+len(failures))%20==0:print('Imported',len(allsets),'failed',len(failures),flush=True)
# Pokémon Pocket is a separate digital game, not the physical collection catalogue.
allsets=[s for s in allsets if s.get('serie',{}).get('id')!='tcgp']
allsets.sort(key=lambda s:s.get('releaseDate',''),reverse=True)
index=[];cards=[]
for s in allsets:
 index.append({k:v for k,v in s.items() if k in ['id','name','logo','symbol','cardCount','serie','releaseDate']}|{'available':len(s.get('cards',[]))}|({'abbr':s['abbreviation']['official']} if s.get('abbreviation',{}).get('official') else {}))
 for c in s.get('cards',[]): cards.append(c|{'setId':s['id'],'setName':s['name'],'official':s.get('cardCount',{}).get('official',0)})
overrides=json.loads((src/'scan-overrides.json').read_text()) if (src/'scan-overrides.json').exists() else {}
corrections=json.loads((src/'card-corrections.json').read_text()) if (src/'card-corrections.json').exists() else {}
for card in cards:
 card.update(corrections.get(card['id'],{}))
 if card['id'] in overrides: card['scanUrl']=overrides[card['id']]['url']
(root/'catalog.json').write_text(json.dumps({'updatedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'sets':index,'cards':cards,'failures':failures},ensure_ascii=False,separators=(',',':')))
print('DONE',len(index),'sets',len(cards),'cards',len(failures),'failures',flush=True)

import subprocess,sys
subprocess.run([sys.executable,str(pathlib.Path(__file__).resolve().parent/"clean-catalog.py")],check=True)
