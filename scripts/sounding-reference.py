import json
import numpy as np
from metpy.calc import surface_based_cape_cin, storm_relative_helicity, bunkers_storm_motion
from metpy.units import units
with open('sounding-reference.json') as f: profile=json.load(f)
rows=[]; previous=float('inf')
for r in profile['levels']:
    if r['t'] is not None and r['td'] is not None and r['td']<=r['t']+1 and r['p']<previous:
        rows.append(r);previous=r['p']
p=np.array([r['p'] for r in rows])*units.hPa
t=np.array([r['t'] for r in rows])*units.degC
td=np.array([min(r['t'],r['td']) for r in rows])*units.degC
cape,cin=surface_based_cape_cin(p,t,td)
print('MetPy SB CAPE/CIN',cape,cin)
w=profile['analysis']['winds'];z=np.array([r['z'] for r in w])*units.m
u=np.array([r['u'] for r in w])*units.knots;v=np.array([r['v'] for r in w])*units.knots
m=profile['analysis']['motion']['right']
for depth in [1000,3000]:
    _,_,srh=storm_relative_helicity(z,u,v,depth=depth*units.m,storm_u=m['u']*units.knots,storm_v=m['v']*units.knots)
    print('MetPy SRH same RM',depth,srh)
