import json,sys
d=json.load(open(sys.argv[1],encoding='utf8'))['state']
for n,s in d['allies'].items(): print(n[-3:],s.get('hp'),'/',s.get('maxHp'),s['effects'],[(k['name'],k.get('remaining')) for k in s['skills']])
print([ (e['hpRatio'],e['attr']) for e in d['enemies']])
