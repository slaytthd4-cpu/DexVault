import json,pathlib,datetime,collections
root=pathlib.Path(__file__).resolve().parents[1];checks={}
for l in (root/'catalogue/scans/scan-verification.jsonl').read_text().splitlines():
 d=json.loads(l);checks[d['url']]=d
candidates=json.loads((root/'catalogue/scans/scan-candidates.json').read_text());verified={c['id']:{'url':c['url'],'source':c['source'],'matchedNumber':c['matchedNumber'],'matchedName':c['matchedName'],'checkedAt':checks[c['url']].get('checkedAt','2026-11-17')} for c in candidates if checks.get(c['url'],{}).get('ok')}
(root/'catalogue/scan-overrides.json').write_text(json.dumps(verified,ensure_ascii=False,separators=(',',':')))
catalog=json.loads((root/'dist/data/catalog.json').read_text())
corrections=json.loads((root/'catalogue/card-corrections.json').read_text())
for c in catalog['cards']:
 c.update(corrections.get(c['id'],{}))
 if not c.get('image'):c.pop('scanUrl',None)
 if c['id'] in verified:c['scanUrl']=verified[c['id']]['url']
missing=[c for c in catalog['cards'] if not c.get('image') and not c.get('scanUrl') and c.get('lang')!='ja']
report={'checkedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'initialMissing':2941,'recovered':len(verified),'remaining':len(missing),'unresolved':[{'id':c['id'],'setId':c['setId'],'name':c['name'],'reason':'no_verified_match' if c['id'] not in {x['id'] for x in candidates} else 'image_unavailable','sourceStatus':checks.get(next((x['url'] for x in candidates if x['id']==c['id']),''),{}).get('status')} for c in missing]}
catalog['scanAudit']={k:report[k] for k in ['checkedAt','initialMissing','recovered','remaining']};(root/'dist/data/catalog.json').write_text(json.dumps(catalog,ensure_ascii=False,separators=(',',':')))
(root/'catalogue/scans/scan-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2));print(json.dumps(catalog['scanAudit']))

import subprocess,sys
subprocess.run([sys.executable,str(pathlib.Path(__file__).resolve().parent/"clean-catalog.py")],check=True)
