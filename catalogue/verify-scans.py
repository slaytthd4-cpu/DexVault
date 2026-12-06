import json,urllib.request,urllib.error,concurrent.futures,pathlib,time
root=pathlib.Path(__file__).resolve().parents[1];candidates=json.load(open(root/'catalogue/scans/scan-candidates.json'));path=root/'catalogue/scans/scan-verification.jsonl';known={}
for p in [path,pathlib.Path('/workspace/scratch/ac0c43ad6072/image-audit/missing-verified.jsonl')]:
 if p.exists():
  for line in p.read_text().splitlines():
   d=json.loads(line)
   if d.get('status') != 'unverified':known[d['url']]=d
jobs={x['url'] for x in candidates};new=[u for u in jobs if u not in known]
def check(u):
 try:
  with urllib.request.urlopen(urllib.request.Request(u,method='HEAD'),timeout=20) as r:return {'url':u,'status':r.status,'ok':r.headers.get('Content-Type','').startswith('image/'),'checkedAt':time.strftime('%Y-%m-%dT%H:%M:%SZ',time.gmtime())}
 except urllib.error.HTTPError as e:return {'url':u,'status':e.code,'ok':False}
 except Exception as e:return {'url':u,'status':'unverified','ok':False}
print('CHECKING',len(jobs),'unique URLs;',len(new),'new',flush=True)
with path.open('a') as out:
 for u in jobs:
  if u in known:out.write(json.dumps(known[u])+'\n')
 out.flush()
 with concurrent.futures.ThreadPoolExecutor(max_workers=48) as pool:
  futures=[pool.submit(check,u) for u in new]
  for n,f in enumerate(concurrent.futures.as_completed(futures),1):
   d=f.result();out.write(json.dumps(d)+'\n');out.flush()
   if n%200==0:print('CHECKED',n,'/',len(new),flush=True)
print('DONE',flush=True)
