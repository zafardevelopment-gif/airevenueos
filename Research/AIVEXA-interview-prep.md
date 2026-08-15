# AIVEXA LLP — Pitch Panel Interview Prep
### Bihar Startup Policy / incubator committee ke saamne kya poocha jayega

---

## Pehle: panel kaun hota hai aur woh kya dhoond raha hai

Bihar Startup Policy ke panel mein aam taur par hote hain: Department of Industries ke officers, incubator representatives, ek-do industry experts, aur kabhi academic members.

**Woh teen cheezein test karte hain:**

1. **Kya yeh waqai innovative hai?** — ya sirf ek aur service company hai
2. **Kya yeh log actually bana sakte hain?** — technical capability aur commitment
3. **Kya paisa wapas aayega aur Bihar ko fayda hoga?** — yeh loan hai, charity nahi

Aap ka har jawab in teen mein se kisi ek ko address karna chahiye.

**Format:** 8-12 minute pitch, phir 10-15 minute Q&A. **Deck 13 slides ka hai — 10 minute mein aaram se ho jayega.**

---

## A. Innovation & product (sab se important section)

### Q1. "Aap ki company to IT services karti hai. Yeh startup kaise hua?"

⚠️ **Yeh sab se khatarnak sawaal hai.** Aap ki business profile mein "services-delivery model" likha hai — panel ne agar woh padha to yeh sawaal zaroor aayega.

**Jawab:**
> "Do cheezein hain. AIVEXA services se revenue banati hai — aur usi revenue se hum apna product bana rahe hain, bina kisi bahar ke paise ke. Lekin hamari asli company AI Revenue OS hai, jo ek proprietary multi-tenant SaaS product hai. Services humein zinda rakhti hain; product hamara business hai. Aaj hum funding is liye maang rahe hain taake product par full-time focus kar sakein."

**Kya NA kahein:** "hum dono karte hain" — yeh confused lagta hai.

---

### Q2. "Ismein innovation kya hai? AI chatbot to sab bana rahe hain."

**Jawab — teen specific cheezein, generic baat nahi:**

> "Teen jagah. **Pehla — compliance.** TRAI 'Robo Call' ko AI ya pre-recorded call as-is define karti hai, yaani India mein har voice AI TCCCPR ke daayre mein hai, penalties ₹10 lakh tak. Zyada tar platforms ismein customer ko akela chhod dete hain. Hamare platform mein DLT registration, DND scrubbing aur consent capture ek **hard gate** hai — koi tenant yeh pass kiye baghair live ja hi nahi sakta.
>
> **Doosra — bhasha.** Sarvam AI primary TTS ke saath Hindi, Maithili, Bhojpuri. Metro platforms yeh nahi karte.
>
> **Teesra — architecture.** Hamare paas provider abstraction layer hai — LLM, STT, TTS, telephony, payments sab interfaces ke peeche hain. Iska matlab hum kisi ek vendor par lock nahi hain, aur per-tenant provider switch kar sakte hain. Yeh cost control aur reliability dono deta hai."

---

### Q3. "Agar OpenAI ya Google yeh feature de dein to?"

**Jawab:**
> "Woh model layer denge — hum uske customer hain, competitor nahi. Jo hum bana rahe hain woh model nahi hai: multi-tenant SaaS, TRAI compliance workflow, Indian telephony integration, aur MSME onboarding jo bina prompt likhe kaam kare. Ek global model company Bihar ke chhote business ke liye DLT registration workflow nahi banayegi. Wahi humara kaam hai."

---

### Q4. "Aap ka product abhi kis stage par hai?"

**Imaandari se jawab dein — jhooth mat bolein.**

> "Architecture aur complete technical specification ready hai. [Jo bhi actually bana hai woh batayein.] Funding ke baad 90 din ka plan bilkul specific hai: Day 30 knowledge base, Day 60 WhatsApp par working demo, Day 75 teen pilot MSMEs, Day 90 pehla paying customer."

⚠️ **Agar aap ke paas demo nahi hai to panel ke saamne jaane se pehle kuch chhota banayein.** Ek chalta hua WhatsApp bot, chahe basic ho, "spec ready hai" se dus guna behtar hai. **Yeh sab se badi single cheez hai jo aap kar sakte hain.**

---

## B. Market & competition

### Q5. "Aap ke competitors kaun hain?"

⚠️ **Trap:** agar aap ne kaha "koi nahi" — panel aap ko naive samajh lega.

**Jawab:**
> "Kaafi hain, aur main naam le sakta hoon. India mein SquadStack, Gnani, Haptik, Kore.ai. Global mein Vapi, Retell, Bland AI. Market $153 million se $958 million tak ja raha hai 35.7% CAGR par.
>
> Lekin unka target Tier-1 enterprise hai — Gnani ke clients HDFC, Airtel, Tata hain. Unka price point aur sales model chhote business ke liye bana hi nahi hai. Hum us khaali jagah ke liye bane hain: MSME pricing, regional languages, aur compliance built-in."

---

### Q6. "Market itna crowded hai to aap kaise survive karenge?"

> "Hum poora market nahi le rahe. Hum do pilot industries se shuru kar rahe hain — real estate aur coaching — aur Bihar se. Ek Darbhanga ka coaching institute Gnani ka customer kabhi nahi banega. Hamare liye woh customer hai. Focus hi hamari strategy hai."

---

### Q7. "Aap ka pehla customer kaun hoga?"

**Specific naam batayein, category nahi.**
> "Darbhanga aur Patna ke real estate brokers aur coaching institutes. Humne [X] businesses se baat shuru kar di hai." — *pitch se pehle yeh baat waqai karein, taake naam le sakein.*

---

## C. Technical & feasibility

### Q8. "Yeh product bohat bara lagta hai. Do log kaise banayenge?"

⚠️ Yeh sawaal zaroor aayega — aap ka spec 10 phases ka hai.

**Jawab:**
> "Bilkul sahi sawaal. Isi liye humne scope guardrail rakha hai. Pehle 6 mahine mein sirf ek channel — WhatsApp aur Email. Voice, jo sab se mushkil hissa hai, Month 7 ke baad aata hai. Aur sirf do industries. Poora industry-agnostic launch tab hoga jab yeh do validate ho jayein. Hum poora vision ek saath nahi bana rahe."

---

### Q9. "Voice AI ki cost kya hai? Kya yeh sustainable hai?"

> "Har call par STT, LLM, TTS aur telephony minutes ka cost aata hai. Isi liye humne do cheezein architecture mein hi daali hain: **provider abstraction** taake sab se sasta provider chun sakein, aur **per-tenant spend cap plus real-time cost dashboard** taake koi runaway campaign surprise bill na bana sake. Voice sirf Growth tier se upar available hai, Starter mein nahi — kyunki wahan margin nahi banta."

---

### Q10. "AI galat jawab de de to?"

> "AI sirf verified knowledge base se jawab deta hai — retrieval-grounded prompting ke saath. Confidence threshold se neeche hone par woh khud kehta hai ke 'main check karke batata hoon' ya insaan ko escalate karta hai. Aur har prompt change human approval ke baad hi live jaata hai, version history aur rollback ke saath."

---

## D. Financial

### Q11. "₹10.5 lakh kaise kharch karenge?"

**Numbers yaad rakhein, deck dekhe baghair bol sakein:**

| Head | Amount |
|---|---|
| Product development (2 developers × 6 months) | ₹4.5 L |
| Cloud & AI infrastructure | ₹2.0 L |
| Compliance setup (DLT, WhatsApp BSP, legal) | ₹1.5 L |
| Pilot deployment (25 MSMEs onboarding) | ₹1.5 L |
| Operations & contingency | ₹1.0 L |
| **Total** | **₹10.5 L** |

---

### Q12. "Yeh loan hai. Wapas kaise karenge?"

⚠️ **Yeh sab se important financial sawaal hai — panel ko yaad hai ke yeh repayable hai.**

> "Do saal ka moratorium hai, phir 8 saal mein repayment. Hamare Starter plan ka price ₹2,999/month hai. Sirf 30 paying customers = ₹90,000 monthly recurring revenue. Repayment ke liye humein us se bohat kam chahiye. Aur AIVEXA ki services revenue pehle se chal rahi hai — repayment product par depend nahi karta."

---

### Q13. "Break-even kab hoga?"

> "Month 12 tak 25+ paying MSMEs ka target hai. Average ₹5,000/month par woh ₹1.25 lakh MRR hai. Hamara burn do developers aur infrastructure ka hai. Month 15-18 ke aas paas operational break-even realistic hai — bashart-e-ke pilot conversion assumption theek nikle."

⚠️ **Over-promise mat karein.** "6 mahine mein profitable" jaise jawab se panel ko lagta hai ke aap ne sochha nahi hai.

---

### Q14. "Aap ne apna paisa kitna lagaya hai?"

> "Company self-funded hai. Services revenue se hum development fund kar rahe hain, aur dono partners full-time bina salary ke kaam kar rahe hain."

Yeh strong jawab hai — commitment dikhata hai.

---

## E. Team & commitment

### Q15. "Aap dono full-time hain?"

Haan kahein aur uspar qaim rahein. Part-time founders ko panel weak maanta hai.

### Q16. "Technical team kahan hai? Sirf do log?"

> "Main khud engineering lead karta hoon aur development kar raha hoon. Funding ke baad 2 full-stack developers, 1 AI/ML engineer aur 1 customer success executive hire karenge — sab Bihar se."

### Q17. "Aap Bihar mein technical talent kaise hire karenge?"

⚠️ Yeh sawaal Bihar panel ke liye emotional bhi hai — carefully answer karein.

> "Bihar se har saal hazaron engineering graduates nikalte hain aur zyada tar bahar chale jaate hain kyunki yahan kaam nahi milta. Hum unhein yahin rehkar deep tech par kaam karne ka mauka de rahe hain. Remote hiring bhi option hai, lekin humari preference local hai — aur yeh hamare mission ka hissa hai, sirf cost saving nahi."

---

## F. Bihar impact (yahan emotion allowed hai)

### Q18. "Bihar ko iska kya fayda?"

**Yeh aap ka sab se strong sawaal hai. Taiyari se jawab dein:**

> "Teen tarah se. **Ek** — pehle 12 mahine mein 4 direct tech jobs, sab Bihar se. **Do** — 25+ Bihar ke MSMEs ko aisi sales capability jo abhi sirf badi companies ke paas hai. **Teen** — Maithili aur Bhojpuri support, jo koi metro platform nahi banata.
>
> Aur ek baat jo mere liye zaroori hai: yeh product Bengaluru mein nahi ban raha. Yeh Darbhanga mein ban raha hai. Agar yeh chal gaya, to yeh saabit karega ke Tier-3 Bihar se deep tech product bana kar poore India ko becha ja sakta hai."

### Q19. "Aap Bihar mein hi rahenge ya baad mein Bengaluru shift kar jayenge?"

⚠️ Panel ko yeh dar hota hai. Saaf jawab dein.
> "Registered office aur development team Bihar mein rahegi. Sales expand hogi — customers har jagah honge — lekin banane ka kaam yahin hoga."

---

## G. Compliance & risk

### Q20. "AI calling to India mein spam maani jaati hai. Legal issue nahi hoga?"

> "Yeh sab se important sawaal hai aur hamara jawab hi hamari taqat hai. TRAI ka framework saaf hai: promotional calls 140-series se, mandatory AI disclosure, DND scrubbing, consent record. Feb 2025 se TRAI seedha principal entity ke khilaf action le sakti hai.
>
> Hum is regulation ke khilaf nahi, uske saath bana rahe hain. Hamare platform par koi tenant DLT registration aur consent capture pass kiye baghair ek bhi call nahi kar sakta. Yeh hard gate hai, checkbox nahi. Zyada tar competitors yeh customer par chhod dete hain — hum nahi."

### Q21. "Data privacy ka kya?"

> "DPDP Act 2023 ke hisaab se design kiya hai — consent capture, right to access/delete/export, retention policy, encryption at rest aur in transit. Har tenant ka data Postgres Row Level Security se isolate hai, aur cross-tenant leakage automated tests se verify hota hai."

---

## H. Mushkil / trap sawaal

### Q22. "Aap fail ho gaye to?"

Ghabrayein nahi — yeh maturity test hai.
> "Sab se bara risk yeh hai ke MSMEs AI calling adopt karne mein waqt lein. Isi liye hum WhatsApp se shuru kar rahe hain, voice se nahi — barrier kam hai. Aur AIVEXA ki services revenue chalti rahegi, to company khatam nahi hoti. Loan repayment product par depend nahi karta."

### Q23. "Yeh sab AI se copy karke likha lagta hai. Aap ne khud socha hai?"

Aisa sawaal aa sakta hai. Shant rahein.
> "Research aur drafting mein maine AI tools use kiye hain — hum AI company hain, yeh natural hai. Lekin problem selection, architecture ke faisle, aur compliance-first approach hamare hain. Main aap ko architecture whiteboard par abhi samjha sakta hoon."

**Aur phir waqai samjha dein.** Isi liye apna spec khud se samajhna zaroori hai.

### Q24. "Aap ko funding nahi mili to kya karenge?"

> "Dheere banayenge — services revenue se. Funding se 12 mahine ka kaam 6 mahine mein ho jayega aur hum 4 log Bihar mein hire kar payenge. Woh farq hai."

---

## Aakhri checklist — pitch se pehle

**Zaroor karein:**

- [ ] Business profile ka **product-first version** taiyar karein (services wali line hata dein)
- [ ] Website (aivexallp.com) par **AI Revenue OS ka page** — panel website dekhta hai
- [ ] **Kuch bhi chalta hua demo** — chahe basic WhatsApp bot ho
- [ ] Kam se kam **2-3 local businesses se baat** karein taake naam le sakein
- [ ] Financial numbers **zubani yaad** — deck dekhe baghair bol sakein
- [ ] Deck **10 minute mein** practice karein, timer laga kar
- [ ] Dono partners saath jayein — **Saista Perween ka bolna zaroori hai** (women-led claim tabhi credible lagta hai)

**Bilkul na karein:**

- ❌ "Competitors koi nahi hain" — instant credibility loss
- ❌ Traction ke baare mein exaggerate — panel verify kar sakta hai
- ❌ "6 mahine mein ₹1 crore revenue" type projections
- ❌ Deck padh kar sunana — usay dekh kar baat karein
- ❌ Technical sawaal par ghabra jaana — "yeh abhi decide nahi kiya, aise soch rahe hain" ek acceptable jawab hai

---

## Ek aakhri baat

Panel un logon ko fund karta hai jinke baare mein unhein lagta hai ke **yeh log kaam kar denge** — sab se chamakdaar idea ko nahi.

Aap ke paas do asli faayde hain jo zyada tar applicants ke paas nahi hote: **aap product already bana rahe hain apne paise se**, aur **aap Darbhanga se ho** — yaani aap ka local impact claim asli hai, banawati nahi.

Yeh dono cheezein clearly kahein. Yahi aap ki application ko baaki se alag karti hain.
