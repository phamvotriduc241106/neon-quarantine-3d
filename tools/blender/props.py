"""Profile-extruded weapon and containment-facility assets."""
import math

from meshcraft import Build, chamfer, marker

def gun(name, collection, mats):
    g = Build(mats)
    panel = g.panel
    if name == "sword":
        g.rod((0,0,-.22),(0,0,.24),.058,"rubber")
        for z in (-.22,-.12,-.02,.08,.18):
            g.rod((0,0,z),(0,0,z+.038),.067,"plate",sides=6)
        panel((0,0,.238),(.22,.115,.106),"black")
        panel((0,.012,.315),(.097,.10,.155),"steel")
        panel((0,.052,.31),(.042,.03,.103),"visor")
        g.prism([(.33,-.045),(.99,-.045),(1.35,.018),(1.13,.065),(.43,.073)],(0,0,0),.042,"sword",yz=True)
        g.prism([(.40,-.012),(.99,-.016),(1.31,.018),(1.08,.036),(.40,.036)],(0,0,0),.046,"whitecore",yz=True)
        return g.object(name,collection)[1]
    specs = {
        "smg": (.68,.14,.18,"amber","warning"),
        "sniper": (1.06,.12,.17,"steel","rail"),
        "shotgun": (.83,.17,.205,"orange","warning"),
    }
    muzzle, width, height, panel_color, light = specs[name]
    end = .48 if name != "sniper" else .65
    receiver = [(-.30,-.018),(-.20,-height*.38),(.24,-height*.38),(end,-.056),
                (end,.084),(.26,.108),(-.18,.108),(-.34,.058)]
    g.prism(receiver,(0,0,0),width,"black",yz=True)
    g.prism([(-.28,.01),(-.085,-.032),(.30,-.03),(end-.025,.025),(end-.025,.080),(-.24,.083)],
            (0,.006,0),width+.021,"plate",yz=True)
    g.prism([(-.22,-.09),(-.060,-.23),(.03,-.205),(-.018,-.05),(-.15,-.045)],
            (0,0,0),.085,"rubber",yz=True)
    g.prism([(-.51,-.15),(-.48,.068),(-.30,.08),(-.15,-.02),(-.36,-.049),(-.45,-.14)],
            (0,0,0),.082,"steel",yz=True)
    panel((0,-.031,-.485),(.104,.229,.072),"rubber")
    barrel_radius = .057 if name == "shotgun" else .035
    g.rod((0,.002,end-.02),(0,.002,muzzle),barrel_radius,"black",sides=10)
    g.rod((0,.002,muzzle-.08),(0,.002,muzzle),barrel_radius+.018,"edge",sides=10)
    g.rod((0,.002,muzzle),(0,.002,muzzle+.004),barrel_radius*.77,"rubber",sides=10)
    for side in (-1,1):
        g.prism([(.084,-.013),(.26,-.013),(end-.055,.014),(end-.055,.056),(.1,.056)],
                (side*(width*.5+.019),0,0),.009,panel_color,yz=True)
        for z in (.15,.209,.268):
            panel((side*(width*.5+.026),.027,z),(.008,.024,.036),light if name!="shotgun" else "black")
    panel((0,.107,.105),(.116,.034,.4 if name!="sniper" else .51),"black")
    for i in range(7):
        panel((0,.128,-.106+i*.056),(.118,.015,.021),"edge")
    if name == "smg":
        g.prism([(.021,-.060),(.034,-.23),(.148,-.227),(.209,-.060)],
                (0,0,0),.089,"steel",yz=True)
        g.prism([(.021,-.060),(.032,-.233),(.149,-.233),(.156,-.205)],
                (0,0,0),.091,"black",yz=True)
        panel((0,.163,.06),(.105,.064,.115),"black")
        panel((0,.169,.121),(.067,.039,.011),"warning")
    elif name == "sniper":
        for side in (-1,1):
            panel((side*.055,.034,.63),(.026,.052,.58),"black")
            panel((side*.072,.032,.63),(.017,.026,.53),"rail")
        g.rod((0,.186,-.103),(0,.186,.245),.055,"black",sides=10)
        g.rod((0,.186,.191),(0,.186,.27),.071,"plate",sides=10)
        g.rod((0,.186,.269),(0,.186,.275),.047,"rail",sides=10)
        g.rod((0,.186,-.128),(0,.186,-.104),.064,"steel",sides=10)
    else:
        panel((0,-.037,.43),(.205,.132,.24),"orange")
        for side in (-1,1):
            for z in (.08,.144,.208):
                g.rod((side*.113,-.05,z),(side*.113,.038,z),.025,"red",sides=6)
                g.rod((side*.113,.038,z),(side*.113,.056,z),.026,"amber",sides=6)
    marker(collection,"Muzzle",(0,.002,muzzle+.004))
    return g.object(name,collection)[1]

def crate(g):
    g.panel((0,1.1,0),(2.2,2.2,2.2),"steel",bevel=.12)
    for side in (-1,1):
        g.panel((0,1.10,side*.997),(1.71,1.48,.112),"black",bevel=.07)
        for x in (-.93,.93):
            g.panel((x,1.1,side*1.006),(.28,2.18,.188),"plate",bevel=.055)
            for y in (.27,1.87):
                g.panel((x,y,side*1.07),(.16,.22,.056),"amber",bevel=.025)
        for y in (.17,2.02):
            g.panel((0,y,side*1.029),(1.86,.185,.141),"edge",bevel=.033)
        for x in (-.24,0,.24):
            g.stripe(x,.59,side*1.059,.26,.15)
    for x in (-.97,.97):
        g.panel((x,2.074,0),(.21,.25,2.19),"plate",bevel=.045)
    g.panel((0,2.125,0),(1.51,.15,1.47),"black",bevel=.045)
    g.panel((0,2.165,.67),(.48,.068,.16),"steel",bevel=.019)
    g.panel((0,2.1825,.67),(.32,.035,.082),"cyan",bevel=.011)
    for x in (-.74,.74):
        for z in (-.72,.72):
            g.rod((x,2.14,z),(x,2.2,z),.047,"edge",sides=6)

def wall(g):
    # One 5.5 unit module, eight modules per physical wall.
    g.panel((0,1.2,0),(5.5,2.4,1.2),"concrete",bevel=.075)
    for x in (-2.55,2.55):
        g.panel((x,1.2,.0),(.27,2.4,1.19),"steel",bevel=.048)
        g.panel((x,.19,0),(.39,.38,1.19),"plate",bevel=.044)
    g.panel((0,2.26,0),(5.12,.27,1.19),"black",bevel=.040)
    g.panel((0,.14,0),(5.12,.26,1.19),"black",bevel=.040)
    for x in (-1.48,0,1.48):
        g.panel((x,1.16,.595),(1.4,1.48,.05),"concrete",bevel=.027)
        g.panel((x,1.77,.63),(1.3,.081,.035),"black",bevel=.018)
        for u in (-.57,.57):
            g.rod((x+u,1.56,.62),(x+u,1.56,.667),.031,"edge",sides=6)
    for i in range(12):
        g.stripe(-2.21+i*.4,.57,.64,.41,.16)

def gate(g):
    g.panel((0,1.8,0),(6.55,3.57,.34),"black",bevel=.11)
    for side in (-1,1):
        g.panel((side*2.98,1.8,.18),(.54,3.6,.62),"steel",bevel=.09)
        for y in (.24,3.28):
            g.panel((side*2.98,y,.22),(.69,.36,.68),"plate",bevel=.064)
        g.panel((side*1.28,1.61,.20),(2.44,2.88,.31),"armor",bevel=.075)
        g.prism([(-1.08,-.93),(.96,.97),(1.08,.88),(-.98,-1.06)],
                (side*1.28,1.63,.382),.055,"steel")
        g.panel((side*.20,1.63,.41),(.082,.69,.086),"plate",bevel=.018)
        g.panel((side*2.987,2.03,.53),(.24,.75,.12),"black",bevel=.030)
        g.panel((side*2.987,2.04,.596),(.109,.44,.054),"hazard",bevel=.022)
        for ix in range(6):
            g.stripe(side*1.31-.95+ix*.38,.58,.39,.42,.26)
    g.panel((0,3.25,.23),(5.46,.49,.60),"steel",bevel=.07)
    g.panel((0,3.29,.573),(1.62,.182,.111),"hazard",bevel=.038)
    g.panel((2.48,1.18,.48),(.22,.30,.094),"black",bevel=.028)
    g.panel((2.48,1.22,.536),(.112,.102,.036),"cyan",bevel=.010)

def lamp(g):
    g.panel((0,.12,0),(.63,.24,.57),"black",bevel=.048)
    g.panel((0,1.62,0),(.20,3.05,.21),"steel",bevel=.037)
    g.panel((.38,3.20,0),(1.0,.24,.28),"black",bevel=.054)
    g.panel((.70,3.04,0),(.73,.18,.30),"plate",bevel=.041)
    g.panel((.70,2.966,.005),(.60,.098,.22),"cyan",bevel=.027)
    for x in (.49,.69,.89):
        g.panel((x,2.99,.004),(.028,.184,.256),"black",bevel=.010)
    for y in (.52,.78,1.035):
        g.stripe(0,y,.119,.178,.132)

def vent(g):
    g.panel((0,.57,0),(2.55,1.14,.72),"steel",bevel=.075)
    g.panel((-.20,.60,.346),(1.91,.83,.17),"black",bevel=.045)
    g.panel((-.20,.58,.398),(1.63,.64,.033),"cyan",bevel=.02)
    for y in (.29,.43,.57,.71,.85):
        g.panel((-.20,y,.45),(1.81,.086,.098),"plate",bevel=.025)
    for x in (-1.1,.72):
        g.panel((x,.60,.439),(.105,.84,.105),"black",bevel=.02)
    g.panel((.982,.67,.386),(.218,.19,.083),"warning",bevel=.029)

def barrier(g):
    g.loft((0,0,0),(0,1.03,0),[(0,chamfer(3.36,.91,.105)),(.20,chamfer(3.36,.91,.105)),
        (.43,chamfer(3.22,.62,.08)),(1,chamfer(3.17,.41,.07))],"concrete")
    for i in range(8):
        g.stripe(-1.38+i*.40,.53,.322,.42,.23)
    g.panel((0,.94,.225),(2.83,.108,.047),"steel",bevel=.015)

def barrel(g):
    g.collar((0,0,0),(0,1.07,0),(.31,.35,.35,.31),(.31,.35,.35,.31),"red",sides=12)
    for y in (.045,.36,.69,1.035):
        g.rod((0,y,0),(0,y+.04,0),.366,"black",sides=12)
    g.rod((.1,1.068,.083),(.1,1.091,.083),.058,"edge",sides=8)
    for x in (-.112,.025,.161):
        g.stripe(x,.53,.355,.135,.126,"amber")

def column(g):
    g.panel((0,1.54,0),(.57,3.08,.63),"steel",bevel=.063)
    for y in (.19,2.92):
        g.panel((0,y,0),(.76,.38,.76),"black",bevel=.05)
    g.panel((0,1.77,.323),(.31,.94,.07),"black",bevel=.029)
    g.panel((0,2.27,.375),(.11,.22,.045),"hazard",bevel=.019)

def conduit(g):
    for y in (.06,.23):
        g.rod((-2.45,y,0),(2.45,y,0),.074,"black")
    for x in (-1.84,0,1.84):
        g.panel((x,.146,0),(.14,.40,.22),"steel",bevel=.033)

def cables(g):
    for i in range(3):
        for j in range(7):
            x=-1.9+j*.54
            offset=i*.116
            g.rod((x,.036,offset+.09*math.sin(j*.84)),(x+.54,.036,offset+.09*math.sin((j+1)*.84)),.04,"black",sides=5)
    for x in (-.95,.46):
        g.panel((x,.050,.102),(.122,.096,.4),"bronze",bevel=.017)

def sign(g):
    g.panel((0,0,0),(1.36,.76,.075),"black",bevel=.045)
    g.panel((0,0,.042),(1.23,.65,.039),"amber",bevel=.035)
    for i in range(4):
        g.stripe(-.46+i*.29,-.208,.064,.245,.091,"black")
    g.prism([(-.175,-.083),(.175,-.083),(0,.173)],(0,.11,.072),.009,"black")
    g.panel((0,.126,.080),(.031,.091,.008),"amber",bevel=.004)
    g.panel((0,.062,.080),(.031,.029,.008),"amber",bevel=.004)

def fence(g):
    width, height = 5.5, 1.53
    for x in (-2.61, 2.61):
        g.panel((x,.80,0),(.16,1.58,.18),"black")
        g.panel((x,1.57,0),(.23,.11,.24),"plate")
    for y in (.09,1.47):
        g.rod((-2.67,y,0),(2.67,y,0),.054,"steel",sides=6)
    for direction in (-1,1):
        for i in range(28):
            x = -.5*width - .95 + i*.23
            low = max(0,(-width/2-x)/.96)
            high = min(height,(width/2-x)/.96)
            if low >= high:
                continue
            g.rod((direction*(x+.96*low),low,.004*direction),
                  (direction*(x+.96*high),high,.004*direction),.017,"mesh",sides=4)

def skyline(g):
    for x, width, height, depth in [(-8.5,4.5,4.9,2.8),(-4.5,2.7,7.7,3.1),
                                   (-.6,4.6,6.2,3),(3.7,3.5,9.4,3.5),(7,3,5.2,2.8),(9.8,2.2,7.5,2.5)]:
        g.panel((x,height/2,0),(width,height,depth),"black",bevel=.16)
        g.panel((x,height,0),(width*.87,.28,depth*.75),"steel",bevel=.04)
        for y in range(2,int(height),2):
            for i in range(int(width)*2):
                if (i*7+y*5+int(height))%6 in (1,3):
                    g.panel((x-width*.39+i*.38,y,depth/2+.015),(.17,.077,.033),"steel",bevel=.009)
        for z in (-.40,.54):
            g.rod((x,height,z),(x,height+.45,z),.039,"steel")
            g.panel((x,height+.46,z),(.13,.071,.12),"hazard",bevel=.01)

PROPS = {f.__name__: f for f in (crate,wall,gate,lamp,vent,barrier,barrel,column,conduit,cables,sign,fence,skyline)}

def prop(name, collection, mats):
    builder = Build(mats)
    PROPS[name](builder)
    return builder.object(name,collection)[1]
