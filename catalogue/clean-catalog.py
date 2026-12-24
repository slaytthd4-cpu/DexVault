import json,pathlib,collections,datetime
root=pathlib.Path(__file__).resolve().parents[1];p=root/'dist/data/catalog.json';c=json.loads(p.read_text())
for k in ('sets','cards'):c[k]=[x for x in c[k] if x.get('lang')!='ja']
fix=json.loads((root/'catalogue/card-corrections.json').read_text())
for x in json.loads((root/'catalogue/scans/scan-candidates.json').read_text()):
 if x['name']!=x['matchedName']:fix.setdefault(x['id'],{})['name']=x['matchedName']
fix.setdefault('2019sm-fr-33',{}).update(editionLabel='Holographique · Spéléologue',imageUnavailable=True)
fix['2019sm-fr-33b']['editionLabel']='Normale · Tête de Fer'
(root/'catalogue/card-corrections.json').write_text(json.dumps(fix,ensure_ascii=False,indent=2))
changes=[]
for card in c['cards']:
 for k,v in fix.get(card['id'],{}).items():
  if card.get(k)!=v:changes.append({'id':card['id'],'field':k,'before':card.get(k),'after':v})
  card[k]=v
c['cards']=[x for x in c['cards'] if x['id']!='2018sm-fr-38']
if not any(x['id']=='2018sm-fr-ponchiot-38' for x in c['cards']):c['cards'].append({'id':'2018sm-fr-ponchiot-38','name':'Ponchiot','localId':'38','official':40,'setId':'2018sm-fr','setName':"Collection McDonald's 2018",'scanUrl':'https://pokecardex-scans.b-cdn.net/sets/MC8/FR/38.jpg?class=hd','localDetails':{'rarity':'Promo','variants':{'normal':True,'reverse':True}}})
# Cartes pas encore chez TCGdex (dont des promos sorties seulement en anglais),
# avec un scan Pokécardex vérifié (cartes-ajoutees.json). Identifiant au format TCGdex : quand TCGdex ajoute
# la carte, sa version passe devant et celle-ci n'est plus ajoutée.
codes={'mep':'MEP','svp':'SVP'}
setinfo={s['id']:s for s in c['sets']}
for cid,extra in json.loads((root/'catalogue/cartes-ajoutees.json').read_text()).items():
 # Leur type est écrit dans la carte : types.js ne connaît que les cartes de TCGdex.
 known=next((x for x in c['cards'] if x['id']==cid),None)
 if known:
  if known.get('localDetails'):known['localDetails']['types']=[extra['type']]
  continue
 sid=cid.rsplit('-',1)[0];s=setinfo[sid]
 details={'rarity':'Promo','types':[extra['type']],'variants':{'holo':True}}|({'illustrator':extra['illustrator']} if extra.get('illustrator') else {})
 c['cards'].append({'id':cid,'name':extra['name'],'localId':extra['localId'],'official':s.get('cardCount',{}).get('official',0),'setId':sid,'setName':s['name'],'scanUrl':f"https://pokecardex-scans.b-cdn.net/sets/{codes[sid]}/FR/{int(extra['localId'])}.jpg?class=hd",'localDetails':details}|({'editionLabel':extra['editionLabel']} if extra.get('editionLabel') else {}))
# Display the anniversary and its classic subset as one extension; keep stable card IDs.
c['setAliases']={'30th-c':'30th'}
for card in c['cards']:
 if card['setId']=='30th-c':
  card['setId']='30th';card['setName']='30ᵉ Anniversaire'
  card['editionLabel']='Collection classique'+(' · '+card['editionLabel'] if card.get('editionLabel') and not card['editionLabel'].startswith('Collection classique') else '')
c['sets']=[s for s in c['sets'] if s['id']!='30th-c']
for s in c['sets']:
 if s['id']=='30th':
  s['cardCount']['total']=sum(x['setId']=='30th' for x in c['cards'])
counts=collections.Counter(x['setId'] for x in c['cards'])
for s in c['sets']:s['available']=counts[s['id']]
order={s['id']:i for i,s in enumerate(c['sets'])}
c['cards'].sort(key=lambda x:(order[x['setId']],int(x['localId']) if x['localId'].isdigit() else 100000,x['localId']))
c['aliases']={'2018sm-fr-38':'2018sm-fr-39'}
c['cleanupAudit']={'date':datetime.datetime.now(datetime.timezone.utc).isoformat(),'imageReview':['2019sm-fr-33'],'cards':len(c['cards']),'sets':len(c['sets'])}
# Numéros de produit Cardmarket (catalogue/import-cardmarket-ids.py) : gardés à chaque import.
cm=root/'catalogue/cardmarket-ids.json'
cm=json.loads(cm.read_text()) if cm.exists() else {}
for card in c['cards']:
 if cm.get(card['id']):card['cm']=cm[card['id']]
# Cartes japonaises (catalogue/import-japonais.py) : toujours après les françaises.
import japonais
japonais.ajouter(c)
p.write_text(json.dumps(c,ensure_ascii=False,separators=(',',':')))
(root/'catalogue/catalog-cleanup-report.json').write_text(json.dumps({'changes':changes,'aliases':c['aliases'],'added':['2018sm-fr-ponchiot-38'],**c['cleanupAudit']},ensure_ascii=False,indent=2))
print(len(changes),'field changes;',len(c['cards']),'cards; 1 duplicate merged; Ponchiot restored; 1 unresolved scan')
