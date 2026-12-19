#!/usr/bin/env python3
"""Generate db/seed/seed.sql with synthetic members, providers, wellness programs.
Deterministic (fixed seed), stdlib only. Usage: python generate_seed.py > seed.sql
All names, practices and phone numbers are fictional (phones use 555-01xx)."""
import base64, hashlib, random, sys

random.seed(20250101)
PASSWORD = "Demo1234!"

def q(s):  # SQL string literal
    return "N'" + str(s).replace("'", "''") + "'"

def pbkdf2(pw, salt):
    h = hashlib.pbkdf2_hmac("sha256", pw.encode(), salt, 100000, 32)
    return f"pbkdf2$sha256$100000${base64.b64encode(salt).decode()}${base64.b64encode(h).decode()}"

PLANS = [
 (1,"Choice PPO Gold","PPO","GRP-88421","610279","9999","HWRX01","87726",20,40,60,250),
 (2,"Choice PPO Silver","PPO","GRP-88422","610279","9999","HWRX02","87726",30,60,75,350),
 (3,"Navigate HMO","HMO","GRP-77310","610279","9998","HWRX03","87726",15,35,50,200),
 (4,"Value EPO","EPO","GRP-66205","610279","9997","HWRX04","87726",35,70,90,400),
]
# zip, city, state, lat, lng (approximate)
ZIPS = [
 ("55374","Rogers","MN",45.1888,-93.5533),("55369","Maple Grove","MN",45.0725,-93.4558),
 ("55447","Plymouth","MN",45.0105,-93.4555),("55401","Minneapolis","MN",44.9837,-93.2700),
 ("55102","Saint Paul","MN",44.9300,-93.1190),("55343","Hopkins","MN",44.9250,-93.4000),
 ("55330","Elk River","MN",45.3038,-93.5677),("55344","Eden Prairie","MN",44.8570,-93.4350),
 ("55420","Bloomington","MN",44.8330,-93.2800),("55443","Brooklyn Park","MN",45.1170,-93.3500),
 ("60601","Chicago","IL",41.8858,-87.6181),("75201","Dallas","TX",32.7876,-96.7985),
 ("85004","Phoenix","AZ",33.4505,-112.0700),("30303","Atlanta","GA",33.7525,-84.3900),
 ("55311","Osseo","MN",45.1190,-93.4020),
 # Each state above gets 20 more real ZIPs near its first city (centroids from GeoNames, CC BY 4.0).
 # Appended, not interleaved, so the seeded providers for the ZIPs above stay the same.
 # Added: 20 more ZIPs in MN
 ("55150","Mendota","MN",44.8858,-93.1612),("55345","Minnetonka","MN",44.9138,-93.485),
 ("55075","South Saint Paul","MN",44.8881,-93.046),("55014","Circle Pines","MN",45.1528,-93.144),
 ("55391","Wayzata","MN",44.9847,-93.5422),("55077","Inver Grove Heights","MN",44.8283,-93.094),
 ("55316","Champlin","MN",45.17,-93.3819),("55083","Stillwater","MN",45.021,-92.9837),
 ("55323","Crystal Bay","MN",44.953,-93.5763),("55356","Long Lake","MN",44.9912,-93.5818),
 ("55317","Chanhassen","MN",44.8679,-93.5359),("55055","Newport","MN",44.8725,-92.9986),
 ("55337","Burnsville","MN",44.7609,-93.2753),("55378","Savage","MN",44.7615,-93.3434),
 ("55090","Willernie","MN",45.0535,-92.957),("55361","Minnetonka Beach","MN",44.9402,-93.5927),
 ("55331","Excelsior","MN",44.9007,-93.5791),("55340","Hamel","MN",45.08,-93.576),
 ("55071","Saint Paul Park","MN",44.8344,-92.9873),("55304","Andover","MN",45.2377,-93.2724),
 # Added: 20 more ZIPs in IL
 ("60804","Cicero","IL",41.8378,-87.7602),("60303","Oak Park","IL",41.885,-87.7845),
 ("60402","Berwyn","IL",41.8347,-87.7914),("60130","Forest Park","IL",41.8744,-87.8106),
 ("60305","River Forest","IL",41.8951,-87.8159),("60712","Lincolnwood","IL",42.008,-87.7361),
 ("60202","Evanston","IL",42.0302,-87.6865),("60707","Elmwood Park","IL",41.9232,-87.8185),
 ("60546","Riverside","IL",41.8379,-87.8213),("60141","Hines","IL",41.8623,-87.8355),
 ("60706","Harwood Heights","IL",41.9643,-87.8162),("60153","Maywood","IL",41.8793,-87.8433),
 ("60171","River Grove","IL",41.9279,-87.8387),("60534","Lyons","IL",41.813,-87.8236),
 ("60076","Skokie","IL",42.0362,-87.7328),("60805","Evergreen Park","IL",41.722,-87.7024),
 ("60456","Hometown","IL",41.7311,-87.7315),("60161","Melrose Park","IL",41.9006,-87.8567),
 ("60155","Broadview","IL",41.8577,-87.8562),("60459","Burbank","IL",41.7447,-87.7699),
 # Added: 20 more ZIPs in TX
 ("75039","Irving","TX",32.8697,-96.9389),("75150","Mesquite","TX",32.8154,-96.6307),
 ("75180","Balch Springs","TX",32.7287,-96.6228),("75116","Duncanville","TX",32.6587,-96.9114),
 ("75041","Garland","TX",32.8794,-96.6411),("75141","Hutchins","TX",32.6396,-96.707),
 ("75134","Lancaster","TX",32.6161,-96.783),("75053","Grand Prairie","TX",32.746,-96.9978),
 ("75001","Addison","TX",32.96,-96.8385),("75081","Richardson","TX",32.9462,-96.7058),
 ("75011","Carrollton","TX",32.9537,-96.8903),("75115","Desoto","TX",32.6041,-96.8653),
 ("75182","Sunnyvale","TX",32.797,-96.5616),("75172","Wilmer","TX",32.5981,-96.6838),
 ("76155","Fort Worth","TX",32.8247,-97.0503),("75030","Rowlett","TX",32.9029,-96.5639),
 ("75104","Cedar Hill","TX",32.5885,-96.9438),("75019","Coppell","TX",32.9673,-96.9805),
 ("76006","Arlington","TX",32.7785,-97.0834),("75048","Sachse","TX",32.9643,-96.6012),
 # Added: 20 more ZIPs in AZ
 ("85287","Tempe","AZ",33.4285,-111.9349),("85301","Glendale","AZ",33.5311,-112.1767),
 ("85257","Scottsdale","AZ",33.4669,-111.9151),("85339","Laveen","AZ",33.3436,-112.1716),
 ("85253","Paradise Valley","AZ",33.5494,-111.9565),("85353","Tolleson","AZ",33.4347,-112.2774),
 ("85202","Mesa","AZ",33.3851,-111.8724),("85226","Chandler","AZ",33.3092,-111.9198),
 ("85329","Cashion","AZ",33.4353,-112.2979),("85381","Peoria","AZ",33.6048,-112.2237),
 ("85392","Avondale","AZ",33.4777,-112.3093),("85372","Sun City","AZ",33.5975,-112.2718),
 ("85363","Youngtown","AZ",33.5908,-112.3013),("85233","Gilbert","AZ",33.3354,-111.8153),
 ("85338","Goodyear","AZ",33.4368,-112.3834),("85374","Surprise","AZ",33.63,-112.3314),
 ("85340","Litchfield Park","AZ",33.5098,-112.4135),("85376","Sun City West","AZ",33.662,-112.3413),
 ("85355","Waddell","AZ",33.5673,-112.4387),("85268","Fountain Hills","AZ",33.6085,-111.7237),
 # Added: 20 more ZIPs in GA
 ("30030","Decatur","GA",33.7699,-84.295),("30002","Avondale Estates","GA",33.7717,-84.2607),
 ("30079","Scottdale","GA",33.7934,-84.2585),("30288","Conley","GA",33.6369,-84.3371),
 ("30021","Clarkston","GA",33.8101,-84.2388),("30297","Forest Park","GA",33.6115,-84.3745),
 ("30080","Smyrna","GA",33.8796,-84.5023),("30294","Ellenwood","GA",33.6166,-84.2939),
 ("30072","Pine Lake","GA",33.7906,-84.2053),("30083","Stone Mountain","GA",33.7942,-84.2018),
 ("30272","Red Oak","GA",33.6259,-84.5163),("30168","Austell","GA",33.7838,-84.5952),
 ("30260","Morrow","GA",33.5849,-84.3247),("30085","Tucker","GA",33.8545,-84.2171),
 ("30067","Marietta","GA",33.9282,-84.4733),("30296","Riverdale","GA",33.5667,-84.4364),
 ("30126","Mableton","GA",33.8332,-84.6031),("30273","Rex","GA",33.5808,-84.2782),
 ("30038","Lithonia","GA",33.6823,-84.161),("30122","Lithia Springs","GA",33.7655,-84.6469),
]
FIRST = ["Alex","Jordan","Sam","Taylor","Morgan","Casey","Riley","Avery","Jamie","Cameron","Quinn","Dana","Priya","Marco","Elena","Noah","Mei","Omar","Lena","Tariq","Grace","Mateo","Hana","Ivan"]
LAST = ["Rivera","Lee","Patel","Nguyen","Okafor","Schmidt","Kowalski","Haddad","Johansson","Garcia","Chen","Murphy","Singh","Rossi","Park","Andersen","Dubois","Nair","Alvarez","Brooks"]
STREETS = ["Main St","Oak Ave","Maple Dr","Cedar Ln","Lake Blvd","Pine St","Elm Ct","Highway 101","Willow Way","Prairie Rd","Birch St","Riverside Dr"]
PRACTICE_A = ["Northstar","Lakeside","Prairie","Evergreen","Summit","Harbor","Cedar Grove","Bluebird","Meadow","Ironwood","Clearwater","Riverbend"]

MED = [("Family Medicine","Family Medicine"),("Internal Medicine","Internal Medicine"),("Pediatrics","Pediatrics"),
       ("Cardiology","Cardiology Associates"),("Dermatology","Dermatology Clinic"),("OB/GYN","Women's Health"),
       ("Orthopedics","Orthopedic Center"),("Urgent Care","Urgent Care"),("Behavioral Health","Counseling Group")]
DEN = [("General Dentistry","Family Dental"),("Orthodontics","Orthodontics"),("Pediatric Dentistry","Kids Dental"),("Oral Surgery","Oral Surgery")]
VIS = [("Optometry","Eye Care"),("Ophthalmology","Eye Institute"),("Optical Retail","Optical")]
RX  = [("Retail","Community Pharmacy"),("Retail","Apothecary"),("Mail Order","Rx Express"),("Specialty","Specialty Rx")]
DEG = {"medical":["MD","DO","NP"],"dentist":["DDS","DMD"],"vision":["OD","MD"]}

lines = []
w = lines.append
w("-- GENERATED by generate_seed.py. Synthetic data only. Do not edit by hand.")
w("SET NOCOUNT ON;")
w("SET QUOTED_IDENTIFIER ON;")
w("DELETE FROM dbo.claims; DELETE FROM dbo.appointments; DELETE FROM dbo.chat_messages; DELETE FROM dbo.chat_sessions; DELETE FROM dbo.enrollments;")
w("DELETE FROM dbo.wellness_programs; DELETE FROM dbo.providers; DELETE FROM dbo.zip_codes;")
w("DELETE FROM dbo.credentials; DELETE FROM dbo.members; DELETE FROM dbo.plans;")
w("GO")

for p in PLANS:
    w("INSERT dbo.plans VALUES (%d,%s,%s,%s,%s,%s,%s,%s,%d,%d,%d,%d);" % (p[0],q(p[1]),q(p[2]),q(p[3]),q(p[4]),q(p[5]),q(p[6]),q(p[7]),*p[8:]))
for z in ZIPS:
    w("INSERT dbo.zip_codes VALUES (%s,%s,%s,%s,%s);" % (q(z[0]),q(z[1]),q(z[2]),z[3],z[4]))

# members
w("SET IDENTITY_INSERT dbo.members ON;")
members = [(1,"Alex","Rivera","demo.member@example.com","1985-04-12","55374",1)]
used = {"alex.rivera"}
i = 2
while len(members) < 12:
    f, l = random.choice(FIRST), random.choice(LAST)
    key = f"{f}.{l}".lower()
    if key in used: continue
    used.add(key)
    dob = f"{random.randint(1950,2002)}-{random.randint(1,12):02d}-{random.randint(1,28):02d}"
    members.append((i,f,l,f"{key}@example.com",dob,random.choice(ZIPS[:10])[0],random.choice([1,1,2,3,4])))
    i += 1
for m in members:
    w("INSERT dbo.members (member_id,member_number,plan_id,first_name,last_name,dob,zip,effective_date) VALUES (%d,%s,%d,%s,%s,%s,%s,%s);"
      % (m[0], q("HW%09d" % (100000000+m[0])), m[6], q(m[1]), q(m[2]), q(m[4]), q(m[5]), q("2025-01-01")))
w("SET IDENTITY_INSERT dbo.members OFF;")
for m in members:
    salt = hashlib.sha256(("salt%d" % m[0]).encode()).digest()[:16]   # deterministic demo salt
    w("INSERT dbo.credentials (member_id,email,password_hash) VALUES (%d,%s,%s);" % (m[0], q(m[3]), q(pbkdf2(PASSWORD, salt))))

# providers
def phone(): return "%s-555-01%02d" % (random.choice(["763","612","651","952","312","214","602","404"]), random.randint(0,99))
def jitter(v): return round(v + random.uniform(-0.04,0.04), 5)
fn = ["Priya","Marcus","Elena","Samuel","Aiko","Daniel","Fatima","Lucas","Grace","Omar","Rachel","Victor","Hannah","Tomas","Nadia"]
ln = LAST
for z in ZIPS:
    zip_, city, st, lat, lng = z
    def add(ptype, spec, suffix, count):
        for _ in range(count):
            practice = f"{random.choice(PRACTICE_A)} {suffix}"
            if ptype == "pharmacy":
                name = practice
                h = random.choice(["Mon-Fri 9am-9pm, Sat-Sun 10am-6pm","Mon-Sat 8am-8pm","Open 24 hours"]) 
                o24 = 1 if h == "Open 24 hours" else 0
                if spec == "Mail Order": h, o24 = "Ships nationwide, phone Mon-Fri 8am-8pm", 0
            else:
                name = f"Dr. {random.choice(fn)} {random.choice(ln)}, {random.choice(DEG[ptype])}"
                h = random.choice(["Mon-Fri 8am-5pm","Mon-Thu 7:30am-4:30pm","Mon-Sat 9am-5pm"])
                o24 = 0
                if spec == "Urgent Care": h, o24 = "Daily 8am-10pm", 0
            w("INSERT dbo.providers (type,name,practice_name,specialty,address,city,state,zip,phone,latitude,longitude,accepting_new,network_tier,hours,open_24_hours) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%d,%s,%s,%d);" %
              (q(ptype),q(name),q(practice),q(spec),q("%d %s" % (random.randint(100,9999),random.choice(STREETS))),q(city),q(st),q(zip_),q(phone()),jitter(lat),jitter(lng),
               1 if random.random()<0.8 else 0, q(random.choice(["Tier 1","Tier 1","Tier 2"])), q(h), o24))
    for spec, suf in random.sample(MED, 4): add("medical", spec, suf, 1)
    for spec, suf in random.sample(DEN, 3): add("dentist", spec, suf, 1)
    for spec, suf in random.sample(VIS, 2): add("vision", spec, suf, 1)
    for spec, suf in random.sample(RX, 3): add("pharmacy", spec, suf, 1)
# guarantee the demo ZIP has coverage of every type incl. 24h pharmacy
w("INSERT dbo.providers (type,name,practice_name,specialty,address,city,state,zip,phone,latitude,longitude,accepting_new,network_tier,hours,open_24_hours) VALUES (N'pharmacy',N'Northstar 24-Hour Pharmacy',N'Northstar 24-Hour Pharmacy',N'Retail',N'21 Prairie Rd',N'Rogers',N'MN',N'55374',N'763-555-0199',45.1900,-93.5500,1,N'Tier 1',N'Open 24 hours',1);")
w("GO")

PROGRAMS = [
 (1,"Walk 10K Challenge","Fitness","Track daily steps with any device and aim for 10,000 a day. Weekly leaderboards and coaching tips.",8,"$50 gift card"),
 (2,"Gym and Fitness Reimbursement","Fitness","Get reimbursed for qualifying gym or studio memberships when you visit 12 times per quarter.",12,"Up to $200 per year"),
 (3,"Healthy Plate Nutrition Coaching","Nutrition","One-on-one sessions with a registered dietitian plus a personalized meal planning guide.",10,"Free coaching sessions"),
 (4,"Mindful Minutes","Mental Health","Guided meditation and stress-management lessons, five minutes a day.",6,"$25 wellness credit"),
 (5,"Annual Wellness Visit Rewards","Preventive Care","Complete your annual physical and recommended screenings to earn a reward.",52,"$75 reward"),
 (6,"Quit Tobacco Support","Tobacco Cessation","Coaching, text support and covered cessation aids to help you quit for good.",12,"Free coaching and aids"),
 (7,"Sleep Better Program","Sleep","Build healthier sleep habits with a six-week guided plan and sleep diary.",6,"$20 wellness credit"),
 (8,"Diabetes Prevention Program","Preventive Care","A year-long lifestyle program for members at risk of type 2 diabetes.",52,"Free enrollment"),
 (9,"Family Fitness Month","Fitness","Monthly activity challenge for the whole household with weekly prizes.",4,"Family prize entry"),
 (10,"Cooking Basics Workshop Series","Nutrition","Virtual cooking classes focused on heart-healthy, budget-friendly meals.",5,"Free recipe kit"),
]
for p in PROGRAMS:
    w("INSERT dbo.wellness_programs VALUES (%d,%s,%s,%s,%d,%s);" % (p[0],q(p[1]),q(p[2]),q(p[3]),p[4],q(p[5])))
for mid, pid in [(1,1),(1,4),(2,3),(3,1),(4,7),(5,5)]:
    w("INSERT dbo.enrollments (member_id,program_id) VALUES (%d,%d);" % (mid,pid))
w("GO")

# Upcoming appointments for the demo member, dated from when the seed loads so they are always in the future.
# (days ahead, hour UTC, provider type, reason)
for days, hour, ptype, reason in [(7, 15, "medical", "Annual physical"), (21, 18, "dentist", "Cleaning and checkup")]:
    w("INSERT dbo.appointments (member_id,provider_id,starts_at,duration_minutes,reason) "
      "SELECT TOP 1 1, provider_id, DATEADD(hour, %d, CAST(DATEADD(day, %d, CAST(SYSUTCDATETIME() AS DATE)) AS DATETIME2(0))), 30, %s "
      "FROM dbo.providers WHERE type = %s AND zip = N'55374' ORDER BY provider_id;" % (hour, days, q(reason), q(ptype)))
w("GO")

# Claims for the demo member, one per status, dated back from when the seed loads.
# (label, days ago, claim type, provider type or None, out-of-network name, description,
#  billed, allowed, member owes, status, status reason)
CLAIMS = [
    ("CLM-0000001", 64, "medical", "medical", None, "Office visit and lab work", "285.00", "190.00", "30.00", "paid", None),
    ("CLM-0000002", 41, "dental", "dentist", None, "Cleaning and X-rays", "210.00", "165.00", "0.00", "approved", None),
    ("CLM-0000003", 27, "vision", None, "ClearSight Optical (out of network)", "Eye exam and glasses", "420.00", None, None, "denied", "Out-of-network vision services are not covered by this plan."),
    ("CLM-0000004", 12, "pharmacy", "pharmacy", None, "Prescription refill", "86.40", None, None, "in_review", None),
    ("CLM-0000005", 3, "medical", None, "Lakeside Urgent Care (out of network)", "Urgent care visit for a sprained ankle", "340.00", None, None, "submitted", None),
]
for num, days, ctype, ptype, pname, desc, billed, allowed, owes, status, reason in CLAIMS:
    provider_sql = ("(SELECT TOP 1 provider_id FROM dbo.providers WHERE type = %s AND zip = N'55374' ORDER BY provider_id)" % q(ptype)) if ptype else "NULL"
    when = "DATEADD(day, -%d, SYSUTCDATETIME())" % (days - 2)
    w("INSERT dbo.claims (member_id,provider_id,provider_name,claim_type,service_date,description,"
      "billed_amount,allowed_amount,member_owes,status,status_reason,submitted_at,updated_at) VALUES "
      "(1,%s,%s,%s,CAST(DATEADD(day, -%d, SYSUTCDATETIME()) AS DATE),%s,%s,%s,%s,%s,%s,%s,%s);"
      % (provider_sql, q(pname) if pname else "NULL", q(ctype), days, q(desc), billed,
         allowed or "NULL", owes or "NULL", q(status), q(reason) if reason else "NULL", when, when))
w("GO")
sys.stdout.write("\n".join(lines) + "\n")
