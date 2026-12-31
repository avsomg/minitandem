/* Pure planning helpers. Public facts and private visit records remain separate.
   Nothing here is shown to a visitor as written: functions return keys, codes and card content, and the interface looks the
   words up in the language dictionaries. Errors carry a stable code besides an English message for logs and the service. */
(() => {
  'use strict';
  const fail = (code, message) => Object.assign(Error(message || code), {code});
  const scenario = a => a.practical?.scenario || ({self:'visit',event:'event',group:'course',individual:'course'}[a.format]);
  // Whether a card says where it is. A full review writes one of these two sentences when no address could be confirmed (the address list of
  // FULL_REVIEW_UNKNOWN_TEXT, editorial/field-contract.mjs; address-placeholder.test.mjs keeps the two alike). It is no address: it is not
  // looked up, routed to, exported or shown as one. The one rule for the card, the lists, the files, the calendar and the place pages. The
  // English card decides, a translation words the sentence in several ways. A description with a landmark ("By the chapel, 1614 Granges;
  // entrance to be confirmed") is an address: it is shown whole and looked up without its last remark.
  const ADDRESS_PLACEHOLDERS=['address to be confirmed','visit address not published'];
  const addressPlaceholder=text=>ADDRESS_PLACEHOLDERS.includes(String(text??'').trim().replace(/[.\s]+$/,'').toLowerCase());
  const usableAddress=text=>Boolean(String(text??'').trim())&&!addressPlaceholder(text);
  const hasAddress=a=>usableAddress((a.english||a).address)&&usableAddress(a.address);
  const address=a=>hasAddress(a)?a.address:'';
  // The English wording of a session's own address, '' when it names none. Places are compared in English only: a translation may word the
  // same address in two ways, or two addresses alike, and must not change what the card offers.
  const sessionAddress=(a,e)=>!e?.address?'':String(a.english?.events?.[a.events.indexOf(e)]?.address??e.address).trim();
  const cardAddress=a=>String((a.english||a).address??'').trim();
  // A calendar often puts the name of the building before the address. Another spelling is the same place only when both full postal
  // addresses independently match the card's verified street point.
  const postalText=value=>value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim()
    .replace(/\s+/g,' ').replace(/^rte\.? /,'route ').replace(/^av\.? /,'avenue ');
  function atPoint(address,label) {
    const parts=address.split(',').map(s=>s.trim());
    if(/^switzerland$/i.test(parts.at(-1)))parts.pop();
    const town=parts.pop(),street=parts.pop();
    // A floor in parentheses can precede the street. Any other number there may indicate a second address.
    const ambiguousPrefix=parts.some(s=>/\d/.test(s.replace(/\(\d{1,2}(?:er|e|ème)\s+étage\)$/iu,'')));
    if(!/^\d{4} .+$/u.test(town||'')||!/ \d+[a-z]?$/i.test(street||'')||ambiguousPrefix)return false;
    return postalText(street+' '+town)===label;
  }
  // The same words with another comma or space are the same address; any other word or number is not.
  const bareAddress=text=>String(text??'').replace(/[\s,]+/g,' ').trim();
  function samePlace(a,e) {
    const session=sessionAddress(a,e),own=cardAddress(a);
    if(!session||bareAddress(session)===bareAddress(own))return true;
    const card=a.english||a,geo=card.geo||a.geo;
    if(card.addressPrecision==='area'||geo?.precision!=='address'||!geo.label||!own)return false;
    const label=postalText(geo.label);
    return atPoint(own,label)&&atPoint(session,label);
  }
  // Whether a session is held elsewhere than the card says; whether the dates name their places one by one (also two rooms of one house);
  // and where a session is: '' when that is not known (never the card's address then).
  const variedAddress=a=>a.events.some(e=>!samePlace(a,e));
  const addressByDate=a=>variedAddress(a)||new Set(a.events.map(e=>bareAddress(sessionAddress(a,e)||cardAddress(a)))).size>1;
  function eventAddress(a,e) {
    const english=sessionAddress(a,e);
    if(!english||english===cardAddress(a))return address(a);
    return usableAddress(english)&&usableAddress(e.address)?e.address:'';
  }
  const OPEN_REMARK='(?:to be confirmed|not published|check the start point)';
  const REMARKS=[new RegExp(`\\s*\\([^()]*${OPEN_REMARK}[^()]*\\)`,'ig'),new RegExp(`\\s*;[^;()]*${OPEN_REMARK}[^;()]*$`,'i')];
  const plainAddress=text=>REMARKS.reduce((value,remark)=>value.replace(remark,''),text).trim();
  // The English wording of the address of the card, or of one of its sessions (e).
  const englishAddress=(a,e)=>sessionAddress(a,e)||cardAddress(a);
  // What a map service is asked for the card, or for one of its sessions: {query, exact} or null when there is nothing to ask. exact: the
  // card's own address or a confirmed point, one can be led to it; anything else is only looked up. The town alone is never offered.
  function placeTarget(a,e=null) {
    const card=a.english||a,own=samePlace(a,e);
    if(eventAddress(a,e)){
      const text=englishAddress(a,e),query=plainAddress(text);
      return query?{query,exact:own&&card.addressPrecision!=='area'&&query===text}:null;
    }
    const g=!own||card.addressPrecision==='area'?null:card.geo;
    return g&&Number.isFinite(g.lat)&&Number.isFinite(g.lon)?{query:g.lat+','+g.lon,exact:true}:null;
  }
  // Where a calendar entry is (its LOCATION, which a calendar leads to): the place alone, '' when it is not known. What is still open about a
  // place is said in words elsewhere, never here. A translated description that holds such a remark gives way to the English one without it.
  function destination(a,e=null) {
    const text=eventAddress(a,e),english=englishAddress(a,e),plain=plainAddress(english);
    return !text?'':plain===english?text:plain;
  }
  // Where a visit planned for a day is, for the plan on the screen and its calendar file alike. open: '' (address says it), 'unknown', or
  // 'byDate' when the card's sessions are held at several places and that day has none, or has several: the card's own address would
  // then lead some families to the wrong door.
  function visitPlace(a,date) {
    const day=a.events.filter(e=>e.date===date),session=new Set(day.map(e=>englishAddress(a,e))).size===1?day[0]:null;
    if(!session&&variedAddress(a))return {address:'',destination:'',target:null,open:'byDate'};
    const where=eventAddress(a,session);
    return {address:where,destination:destination(a,session),target:placeTarget(a,session),open:where?'':'unknown'};
  }
  const addDays = (date,n) => {const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
  function range(mode,date,month) {
    if(mode==='today')return [date,date];
    if(mode==='week')return [date,addDays(date,6)];
    if(mode==='weekend'){
      const day=new Date(date+'T12:00:00Z').getUTCDay();
      const start=day===0?date:addDays(date,(6-day+7)%7);
      return [start,day===0?date:addDays(start,1)];
    }
    if(mode==='month')return [month+'-01',new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0,12)).toISOString().slice(0,10)];
    return [date,'9999-12-31'];
  }
  function matches(a,preset) {
    if(!preset)return true;
    if(preset==='indoor')return a.practical?.indoor?.value===true;
    if(preset==='walkin')return ['free','trial'].includes(access(a))&&!noSingleVisit(a);
    if(preset==='booked')return a.practical?.booking?.value===true;
    // Neither said: not known, so it is no invitation to come unannounced.
    if(preset==='bookask')return typeof a.practical?.booking?.value!=='boolean';
    if(preset==='short')return a.practical?.leave?.value===true || (a.practical?.duration?.value>0 && a.practical.duration.value<=60);
    return false;
  }
  const needKeys=['trial','flexible','small','noCourse','changing','access'];
  function matchesNeeds(a,selected) {
    return [...selected].every(key=>{
      const p=a.practical||{};
      if(key==='small')return Number.isFinite(p.groupSize?.value)&&p.groupSize.value>0&&p.groupSize.value<=6;
      if(key==='noCourse')return p.commitment?.value===false;
      const field={trial:'trial',flexible:'leave',changing:'changing',access:'access'}[key];
      return Boolean(field&&p[field]?.value===true);
    });
  }
  // Whether something that ends at `end` is over at the clock time `now`: from the minute of its end on ("until 11:00" at 11:00). Without a
  // published end nobody can tell, so it is not; "00:00" is the end of the day. The one rule for a session, a day's hours and the filters.
  const clockMinutes=time=>{const m=String(time??'').trim().match(/^(\d{1,2}):(\d{2})$/);return m?Number(m[1])*60+Number(m[2]):null;};
  function ended(end,now) {
    const at=clockMinutes(end),time=clockMinutes(now);
    return Boolean(at)&&time!==null&&at<=time;
  }
  function matchesWhen(a,mode,date,time='00:00') {
    if(!mode)return true;
    const [from,to]=range(mode,date);
    return a.events.some(e=>e.date>=from&&e.date<=to&&(e.date!==date||!ended(e.end,time)));
  }
  const facilityKeys=['indoor','duration','access','changing','toilet','feeding','playArea','parking'];
  const attendanceKeys=['','went','missed'];
  const usefulnessKeys=['','yes','no'];
  // How old the card's own check date is, in whole days at `today`; null when the card has no valid date (or it lies in the future), so nothing is invented.
  // After STALE_CHECK_DAYS the card page adds a hint; the card's status is not changed by it. 60 days: twice the usual 30-day review window of an
  // active card (reviewAfter), and the lower end of the 60-90 day cycle planned for venues; a term-based schedule can change within that time.
  const STALE_CHECK_DAYS=60;
  function checkAge(a,today) {
    if(!validDate(a?.checked)||!validDate(today))return null;
    const days=Math.round((Date.parse(today+'T12:00:00Z')-Date.parse(a.checked+'T12:00:00Z'))/86400000);
    return days>=0?days:null;
  }
  const checkStale=(a,today)=>{const d=checkAge(a,today);return d!==null&&d>STALE_CHECK_DAYS;};
  // What a family has to settle before it sets out, one rule for the lists, the card, the plans, the files and the pages:
  // 'free' no booking needed (the page says so), 'book' booking needed, 'course' a place in a course, 'ask' nothing is published although it
  // matters, 'full' no place when the page was last read, '' nothing to settle (a playground, a trail, a library, a feast open to all). A price is no booking rule, and open registration is no free place.
  // Silence matters for a group, an event or a lesson, and for a pool or an indoor play hall. What such a place is decides, not its price: a
  // pool whose price is not published is no less uncertain. A beach has nothing to book; a pool is named as one or is indoors.
  const POOL=/\b(?:pool|piscine|pataugeoire|hallenbad|schwimmbad|freibad)\b/i;
  const admits=a=>a.format==='self'&&(a.category==='water'?a.practical?.indoor?.value===true||POOL.test((a.english||a).name):a.practical?.indoor?.value===true&&['play','movement'].includes(a.category));
  // The whole group, not one of several ("MINIS 2 was full; the other two groups still had places"), and not a condition ("if the group is
  // full"). The English card decides, as everywhere.
  const FULL=/(?:\b(?:the|this) (?:current )?|\()(?:group|course|class) (?:is )?(?:currently |now )?(?:full|fully booked)\b|^no places available\b|\bregistrations? (?:for [\d–-]+ )?(?:is|are) (?:currently |now )?closed\b/i;
  const PARTLY=/\b(?:if|when|once|unless)\b|\bother (?:\w+ )?(?:groups?|courses?|classes)\b/i;
  // "The group is full for 4–12 months" on a course for 4 months to 5 years: one of its groups is full, not the course.
  const oneAgeGroup=(a,text)=>{const m=text.match(/(\d+)\s*(?:[–-]|to)\s*(\d+)[\s-]*(month|year)/i);if(!m)return false;
    const years=n=>m[3].toLowerCase()==='month'?n/12:+n;return Number.isFinite(a.max)&&a.max!==null&&years(m[2])<a.max||Number.isFinite(a.min)&&a.min!==null&&years(m[1])>a.min+1;};
  const full=a=>a.format!=='self'&&(e=>[e.schedule,e.practical?.booking?.text,...e.notes||[],...e.practical?.warnings||[]].some(text=>FULL.test(text??'')&&!PARTLY.test(text)&&!oneAgeGroup(a,text)))(a.english||a);
  // Only the trial lessons are open to anyone who turns up; after them the family signs up. "No booking" alone would promise every visit.
  const TRIAL_FIRST=/\bregist\w*\b[^.]*\bafter\b[^.]*\btrial\b|\btrial\b[^.]*\b(?:before|then)\b[^.]*\bregist/i;
  const trialOnly=a=>a.practical?.booking?.value===false&&a.practical?.trial?.value===true&&(e=>TRIAL_FIRST.test(e.practical?.booking?.text??'')||TRIAL_FIRST.test(e.practical?.trial?.text??''))(a.english||a);
  // What a family agrees to when it signs up (a certificate, payment ahead, renewal by default, a course sold only as a whole), as the card says it.
  const TERMS=/\bcertificate\b|\brenew|\bpayable in advance\b|\bnon-refundable\b/i;
  // Whether an English sentence only repeats what another text says: nearly all its words, every number and every "not" or "only" stand there.
  const wordsOf=text=>[...new Set(String(text??'').toLowerCase().match(/[\p{L}\d'’]+/gu)||[])],STRICT=/^(?:not|no|never|only|\d+)$/;
  function saidIn(text,other) {
    const words=wordsOf(text),there=new Set(wordsOf(other)),long=words.filter(word=>word.length>3);
    return long.length>2&&words.every(word=>!STRICT.test(word)||there.has(word))&&long.filter(word=>there.has(word)).length/long.length>=.75;
  }
  const sentences=text=>String(text??'').split(/(?<=[.!?])\s+(?=\p{Lu})/u);
  function terms(a) {
    const p=a.practical||{},english=(a.english||a).practical||{},bound=p.commitment?.value===true;
    let booking=trialOnly(a)||p.booking?.value===true&&TERMS.test(english.booking?.text??'')?p.booking.text:'';
    // A sentence of the booking rule that the commitment says too is left to the commitment. The English card decides, sentence by sentence.
    const parts=sentences(english.booking?.text),shown=sentences(booking);
    if(booking&&bound&&parts.length===shown.length)booking=shown.filter((_,i)=>!saidIn(parts[i],english.commitment?.text)).join(' ');
    return [booking,bound?p.commitment.text:''].filter(Boolean);
  }
  // The same terms once more in a warning or a note of the card: shown once, above.
  const repeatsTerms=(a,text)=>{const said=terms(a.english||a);return said.length>0&&saidIn(text,said.join(' '));};
  function access(a) {
    if(full(a))return 'full';
    if(admission(a)==='course')return 'course';
    const booking=visitConditions(a).booking;
    return booking===true?'book':booking===false?(trialOnly(a)?'trial':'free'):(a.format==='event'&&a.category==='events'?/\d/.test(String((a.english||a).price??'')):a.format!=='self'||admits(a))?'ask':'';
  }
  // A group paid for the year or the season: one visit cannot be bought, whatever the booking rule is.
  const byYear=a=>a.format!=='self'&&a.priceKind==='year';
  // What the first amount of the price pays for, as the English price says it: one lesson, a period (month, semester, billing cycle), a whole
  // course; '' when it does not say. Whether a family has to buy more than that is another fact (practical.commitment).
  const PERIOD=/^\D*[\d.,–-]+[^;,(]*?(?:\bper|\/|\bfor the)\s+(?:billing cycle|semester|trimester|quarter|month|term|year|season)\b/i;
  const LESSON=/^\D*[\d.,–-]+[^;,(]*?(?:\bper\s+(?:[^\s;,(]+\s+){0,3}(?:session|lesson|class)\b|\/\s*(?:session|lesson|class|\d+\s*min\w*)\b)/i;
  const BLOCK=/\bper course\b|\bfor (?:the|an?)\b[^;,(]*\bcourse\b|(?:\/|\bfor)\s*\d+\s+(?:sessions|lessons|classes)\b/i;
  const priceUnit=a=>{const text=String((a.english||a).price??'').split(';')[0];return PERIOD.test(text)?'period':LESSON.test(text)?'lesson':BLOCK.test(text)?'course':'';};
  // Hours at which not everyone is let in ("entry between 06:00 and 08:00 only with a subscription"): the parts of the schedule that say so,
  // for one day of the week when a date is given. The English schedule decides. Its part is found in the
  // translation by its place or, when one of them has lost a past sentence, by its hours; only without either is the text shown whole.
  const ENTRY_RULE=/\bonly (?:with|for|by)\b|\breserved for\b|\bmembers only\b/i,DAY_NAMES=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  function entryRules(a,date='') {
    const parts=String((a.english||a).schedule??'').split(';'),shown=String(a.schedule??'').split(';'),day=date?DAY_NAMES[new Date(date+'T12:00:00Z').getUTCDay()]:'';
    const hits=parts.map((part,i)=>({part,i})).filter(({part})=>ENTRY_RULE.test(part)&&(!day||part.includes(day)||!DAY_NAMES.some(name=>part.includes(name))));
    if(!hits.length)return [];
    // "Tuesday 06:00-21:00 (entry between 06:00 and 08:00 only with …)": the day and the rule; the day's full hours stand in the schedule.
    const brief=(part,i)=>{const m=part.trim().match(/^(\D+?)\s*\d.*\(([^()]+)\)\.?$/);return m&&ENTRY_RULE.test(parts[i].match(/\(([^()]+)\)/)?.[1]??'')?`${m[1].trim()}: ${m[2].trim()}`:part.trim();};
    const times=text=>(text.match(TIMES)||[]).join(),same=i=>{const found=shown.filter(text=>times(text)&&times(text)===times(parts[i]));return found.length===1?found[0]:'';};
    const texts=hits.map(({i})=>shown.length===parts.length?shown[i]:same(i));
    return texts.every(Boolean)?hits.map(({i},n)=>brief(texts[n],i)):[String(a.schedule).trim()];
  }
  // A sentence of the English card that says such a rule once more: its hours are all in one. The card then says it once, at the top.
  const TIMES=/\b\d{1,2}[:.]\d\d\b/g;
  const repeatsRule=(a,text)=>{const times=String(text??'').match(TIMES)||[];return times.length>0&&ENTRY_RULE.test(text)&&entryRules(a.english||a).some(rule=>times.every(time=>rule.includes(time)));};
  const informationKeys=['','enough','missing'];
  // Each warning is {code} (generated here, worded by the interface) or {text} (published card content, shown as written).
  // over: the published dates ran out earlier today (catalogue.js isOver knows the hour, a date alone does not).
  function warnings(a,date,over=false) {
    const result=(a.practical?.warnings||[]).map(text=>({text}));
    const add=(code,first=false)=>result[first?'unshift':'push']({code});
    if(a.status==='closed')add('closed',true);
    if(a.status==='excluded')add('archived',true);
    // The last date the hours are confirmed for, which is not a closure (METHOD.md): the text names the date.
    const ran=()=>result.push({code:'scheduleExpired',date:a.scheduleValidThrough});
    if(a.scheduleValidThrough&&a.scheduleValidThrough<date)ran();
    else if(a.events.length&&a.events.every(e=>e.date<date))add('datesPassed');
    else if(over)a.events.length?add('datesPassed'):ran();
    if(a.reviewAfter&&a.reviewAfter<date)add('reviewDue');
    if(a.practical?.booking?.value===true)add('bookingRequired');
    if(a.addressPrecision==='area')add('entranceUnknown');
    else if(!hasAddress(a))add('placeUnknown');
    if(a.parent==='unknown')add('adultUnconfirmed');
    if(a.priceKind==='unknown')add('priceUnclear');
    if(!a.languages.length&&a.format!=='self')add('languageUnconfirmed');
    if(a.min===null&&a.max===null&&!a.ageException)add('ageNotPublished');
    if(a.status==='check'&&!result.length)add('confirmWithOrganiser');
    const seen=new Set();
    return result.filter(w=>{const key=w.code?'c:'+w.code:'t:'+w.text;if(seen.has(key))return false;seen.add(key);return true;});
  }
  const visitFieldKeys=['booking','observe','trial','leave','commitment','groupSize','leader','standardGerman'];
  // value: true/false/null as published; text: card content or '' when nothing is published for that condition.
  function visit(a) {
    return [{key:'parent',value:a.parent==='yes'?true:a.parent==='no'?false:null,text:a.parentDetails||'',source:a.sources[0]?.url},
      ...visitFieldKeys.map(key=>({key,value:a.practical?.[key]?.value??null,text:a.practical?.[key]?.text||'',source:a.practical?.[key]?.source}))];
  }
  function shareIds(value,allowed) {
    if(typeof value!=='string'||value.length>4000)return [];
    return [...new Set(value.split(',').filter(id=>/^[a-z0-9-]{1,80}$/.test(id)&&allowed.has(id)))].slice(0,50);
  }
  function shareURL(base,ids,allowed) {
    const clean=shareIds(ids.join(','),allowed);
    if(!clean.length)throw fail('share.none','Choose at least one place.');
    const url=new URL(base);url.search='';url.hash=new URLSearchParams({view:'shared',list:clean.join(',')}).toString();return url.href;
  }
  function familyPrice(a,childAges,adults) {
    const tariff=a.practical?.tariff;
    if(!tariff)return null;
    const ages=Array.isArray(childAges)?childAges:[childAges];
    if(!ages.length||ages.length>6||!Number.isInteger(adults)||adults<1||adults>4)return null;
    const children=ages.map(age=>tariff.children.find(t=>Number.isFinite(age)&&age>=t.min&&age<t.until));
    if(children.some(child=>!child))return null;
    return {total:children.reduce((sum,child)=>sum+child.price,adults*tariff.adult),adultTotal:adults*tariff.adult,childTotals:children.map(child=>child.price),text:tariff.note,source:tariff.source};
  }
  // From this age on, suitability is uncertain (not excluded). Only a real number is a bound: a missing field and null (how an editor clears it)
  // mean there is none, and 0 is a bound like any other. One rule for the match (catalogue.js ageFit) and for the reasons below.
  // A limit in words only ("until the first year of Kindergarten") is a limit too, though no number is published: kindergarten starts at 4 in
  // the canton, so from 4 on it has to be asked. "To the end of kindergarten" covers those years and is left alone. The English text decides.
  const untilKindergarten=a=>a.max===null&&/\b(?:until|up to|to|before)\b(?![^.;,(]*\bend of\b)[^.;,(]*\bkindergarten\b/i.test((a.english||a).age||'');
  const ageUncertain=(a,age)=>Number.isFinite(a.ageUpperUncertainFrom)?age>=a.ageUpperUncertainFrom:age>=4&&untilKindergarten(a);
  // The chosen age is one number. A whole one is a year of life: 0 is 0-11 months, 2 is 24-35 months. One that is not whole is an age in
  // completed months: the middle of that month, so that 12 and 24 months are not taken for the whole years 1 and 2.
  const MONTHS_UNTIL_AGE=3;
  const ageOfMonths=n=>(n+.5)/12;
  const ageMonths=age=>Number.isFinite(age)&&!Number.isInteger(age)?Math.floor(age*12+1e-6):null;
  const ageYear=age=>Number.isFinite(age)?Math.floor(age):null;
  // The months a child of the chosen age may be in, [from, until).
  const ageSpan=age=>{const m=ageMonths(age);return m===null?[age*12,(age+1)*12]:[m,m+1];};
  // A published limit in years as months: 0.33 is 4 months. Only the rounding of the data is undone, any other fraction stays as it is.
  const inMonths=years=>{const n=years*12,whole=Math.round(n);return Math.abs(n-whole)<.1?whole:n;};
  // An upper limit holds for its whole last unit: "up to 4 years" is the whole year of 4, "up to 36 months" the month 36 and not the year of
  // 3, "up to 4.5 years" the month 54. The organiser's own wording (the English text) says whether the limit is in months.
  const maxInMonths=a=>Number.isInteger(a.max)&&a.max>0&&new RegExp(`\\b${a.max*12}[\\s-]*months?\\b`,'i').test((a.english||a).age||'');
  const ageLimits=a=>({from:a.min===null?null:inMonths(a.min),until:a.max===null?null:Number.isInteger(a.max)&&!maxInMonths(a)?(a.max+1)*12:inMonths(a.max)+1});
  // One comparison for the activities and the Daycare places. false: no child of the chosen age is inside the limits; 'part': some are;
  // 'from' or 'until' says which limit divides them; true: all are. A limit that is not published excludes nobody.
  function ageWithin({from,until},age){
    const [low,high]=ageSpan(age);
    if((from!==null&&from>=high)||(until!==null&&until<=low))return {fits:false,part:''};
    return {fits:true,part:from!==null&&from>low?'from':until!==null&&until<high?'until':''};
  }
  // A published minimum that a child of the chosen age may have reached. No minimum: false (the caller decides what that means).
  const ageFrom=(a,age)=>a.min!==null&&ageWithin({from:ageLimits(a).from,until:null},age).fits;
  const ageInside=(a,age)=>ageWithin(ageLimits(a),age).fits;
  // The limit that a child of the chosen age may be on the wrong side of, {from} or {upTo}: the card is found, but nothing says that it fits.
  const agePart=(a,age)=>{const {part}=ageWithin(ageLimits(a),age);return part==='from'?{from:a.min}:part==='until'?{upTo:a.max}:null;};
  // A card from 0 with no upper bound whose age text says nothing about the youngest ("Family beach; the age range for the playground is not
  // stated", or only a price for children): 0 stands for "nobody is turned away by age", not for a published minimum.
  const ageAssumed=a=>a.min===0&&a.max===null&&Boolean((a.english||a).age)&&!/birth|\b0\b|newborn|bab(?:y|ies)|months|(?:any|all|every) ages?|no (?:lower|minimum)/i.test((a.english||a).age);
  // "Recommended for ages 3–7; younger and older children are admitted" (ageException): everybody may come, but the organiser calls it
  // suitable for these ages only. {min, max} in whole years, null when the card recommends no numbers.
  const ageRecommended=a=>{const m=a.ageException&&/\brecommended (?:for )?(?:ages?|children aged)\s+(\d+)\s*(?:[–-]|to)\s*(\d+)\b/i.exec((a.english||a).age||'');return m?{min:Number(m[1]),max:Number(m[2])}:null;};
  // The organiser's age text also names a weight ("start at a weight of 6 kg"): the English text decides, a translated card keeps it.
  const ageWeight=a=>/\bkg\b/i.test((a.english||a).age||'');
  const ageKilos=a=>/(\d+(?:[.,]\d+)?)\s*kg\b/i.exec((a.english||a).age||'')?.[1]||'';
  // Reasons are codes; the interface words them.
  function matchReasons(a,age,parentRequired,walkinRequired,date) {
    const reasons=[];
    if(age!==null){
      if(ageFrom(a,age)&&ageInside(a,age)&&!ageUncertain(a,age)&&!agePart(a,age)&&!ageAssumed(a))reasons.push('ageInRange');
      else reasons.push('ageToConfirm');
    }
    if(parentRequired&&a.parent==='yes')reasons.push('adultJoins');
    if(walkinRequired&&a.practical?.booking?.value===false&&!noSingleVisit(a))reasons.push('noBookingBySource');
    if(date&&a.events.some(e=>e.date===date))reasons.push('publishedDate');
    return reasons;
  }
  // ---- Notices that are over ----
  // A notice that names a date or a range of dates, all behind us, is no longer news: "Closed 3-10 October 2026" on the 17th, "The next
  // published meeting is 15 October 2026" on the 16th. It is not shown; the data keep it. The dates are read as the editorial alarm reads
  // them (editorial/alarm.mjs lineDates, in English, German and French), and the same "still in force" rule applies: a closure "since /
  // from" a past date, or without an end, is still in force and stays; only an explicit end in the past makes a notice obsolete.
  // Conservative on top of that: every date of the clause must carry its year (a day and month alone may be a yearly closure, as
  // "Closed on 25 December"; the alarm guesses the year, this does not), a closure, cancellation or "next" word must come right before
  // the first date (within 60 characters, no weekday between), and a bare year is no date. Anything else stays. The unit is the clause
  // (a sentence, or a part between ";" and the dot), so one obsolete clause of a paragraph goes and the rest stays.
  const MONTHS={januar:1,jänner:1,janvier:1,january:1,jan:1,februar:2,février:2,fevrier:2,february:2,feb:2,févr:2,fév:2,märz:3,maerz:3,mars:3,march:3,mär:3,april:4,avril:4,apr:4,avr:4,
    mai:5,may:5,juni:6,juin:6,june:6,jun:6,juli:7,juillet:7,july:7,jul:7,juil:7,august:8,août:8,aout:8,aug:8,september:9,septembre:9,sept:9,sep:9,oktober:10,octobre:10,october:10,okt:10,oct:10,
    november:11,novembre:11,nov:11,dezember:12,décembre:12,decembre:12,december:12,dez:12,déc:12,dec:12};
  const MONTH_RE=Object.keys(MONTHS).sort((a,b)=>b.length-a.length).join('|');
  const NUMERIC_DATE=/(?<!\d)(\d{1,2})\.\s?(\d{1,2})\.(?:\s?(\d{4}|\d{2})(?!\d))?|(?<!\d)(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?!\d)/gu;
  const NAMED_DATE=new RegExp(`(?<!\\d)(\\d{1,2})(?:er)?\\.?\\s(${MONTH_RE})\\.?(?:\\s(\\d{4}))?(?![\\p{L}\\p{N}])`,'giu');
  const word=source=>new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}\\p{N}])`,'iu');
  const DATE_AHEAD=`(?:(?:dem|le|la|the|den|der|l')\\s*)?(?:\\d{1,2}(?:er)?\\.?\\s?(?:\\d{1,2}[./]|(?:${MONTH_RE})(?![\\p{L}]))|(?:${MONTH_RE})(?![\\p{L}])|20\\d\\d(?!\\d))`;
  const SINCE=new RegExp(`(?<![\\p{L}\\p{N}])(?:seit|depuis|since|ab|dès|from|as of|per|à partir (?:du|de))\\s+${DATE_AHEAD}`,'iu');
  const UNTIL=new RegExp(`(?<![\\p{L}\\p{N}])(?:bis(?: zum| und mit| am| ende)?|jusqu'(?:au|à|en|a)|until|till|through|thru|au|à|to)\\s+${DATE_AHEAD}|(?<=[\\d.])\\s*[–-]\\s*${DATE_AHEAD}`,'iu');
  const START=new RegExp(`(?<![\\p{L}\\p{N}])(?:starts?|started|begins?|began|beginning|beginnt|startet|débute|commence)(?:\\s+(?:on|am|le|the|den|dem|vom|du))?\\s+${DATE_AHEAD}`,'iu');
  const LASTING=word(['permanently','permanent closure','closed for good','until further notice','indefinitely','no longer (?:available|offered|takes? place)','dauerhaft','definitiv','endgültig','unbefristet',
    'bis auf weiteres','auf unbestimmte zeit','betriebsaufgabe','aufgelöst','nicht (?:mehr )?weitergeführt','définitivement','définitives?',"jusqu'à nouvel (?:avis|ordre)",'durée indéterminée',
    "cessation d'activités?","n'est plus (?:proposée?|organisée?)"].join('|'));
  const NOTICE_CUE=new RegExp(`(?<![\\p{L}\\p{N}])(?:closed?|closures?|shut|renovations?|refurbishment|cancell?ed|postponed|suspended|unavailab\\p{L}*|next(?! to)|upcoming|geschlossen|schliessung|schliesst|nichtverfügbar\\p{L}*|gesperrt|sperrung|umbau|sanierung|bauarbeiten|abgesagt|verschoben|`+
    `nächste[nrsm]?|kommende[nrsm]?|fermé\\p{L}*|fermetures?|indisponib\\p{L}*|inaccessib\\p{L}*|travaux|rénovations?|annulé\\p{L}*|reporté\\p{L}*|suspendu\\p{L}*|prochain\\p{L}*)(?![\\p{L}\\p{N}])`,'giu');
  // A weekday between the closure word and the date means a standing rule ("Closed on Mondays and 5-9 October 2026"): the clause stays.
  // A weekday right before the date only names the day ("Closed on Tuesday 6 October 2026").
  const WEEKDAY_SOURCE="(?:mon|tues|wednes|thurs|fri|satur|sun)days?|(?:mon|diens|donners|frei|sams|sonn)tags?|mittwochs?|(?:lun|mar|mercre|jeu|vendre|same)dis?|dimanches?|wochenend\\p{L}*|week-?ends?";
  const WEEKDAY=word(WEEKDAY_SOURCE),WEEKDAY_LAST=new RegExp(`(?<![\\p{L}\\p{N}])(?:${WEEKDAY_SOURCE})[\\s.,]*$`,'iu');
  const noticeKey=text=>String(text).normalize('NFC').toLowerCase().replace(/ß/g,'ss').replace(/[’‘ʼ´`]/g,"'").replace(/[\u00a0\u202f\u2007\u2009]/g,' ').replace(/\s+/g,' ').trim();
  const YEAR=/(?<!\d)(20\d\d)(?!\d)/g;
  // The calendar days a text names, as {day:'YYYY-MM-DD', at:position}, and the days it names without a year, and the bare years left over.
  function noticeDays(key) {
    const found=[],rest=[];let yearless=0;
    const add=(match,d,m,y)=>{
      if(m<1||m>12||d<1||d>31)return;
      rest.push([match.index,match[0].length]);
      if(y)found.push({day:new Date(Date.UTC(y.length===2?2000+Number(y):Number(y),m-1,d)).toISOString().slice(0,10),at:match.index});else yearless++;
    };
    for(const x of key.matchAll(NUMERIC_DATE))add(x,Number(x[1]??x[4]),Number(x[2]??x[5]),x[3]??x[6]);
    for(const x of key.matchAll(NAMED_DATE))add(x,Number(x[1]),MONTHS[x[2].toLowerCase()],x[3]);
    let blank=key;for(const [at,length] of rest)blank=blank.slice(0,at)+' '.repeat(length)+blank.slice(at+length);
    return {days:found.sort((a,b)=>a.at-b.at),yearless,years:[...blank.matchAll(YEAR)].map(m=>Number(m[1]))};
  }
  // true: this clause is a notice whose dates are all over and which is not still in force.
  function pastNotice(clause,today) {
    const key=noticeKey(clause),{days,yearless,years}=noticeDays(key);
    if(!days.length||yearless||days.some(d=>d.day>=today)||years.some(y=>y>=Number(today.slice(0,4))))return false;
    if(LASTING.test(key)||(SINCE.test(key)||START.test(key))&&!UNTIL.test(key))return false;
    return [...key.matchAll(NOTICE_CUE)].some(cue=>{const gap=key.slice(cue.index+cue[0].length,days[0].at);return cue.index<days[0].at&&gap.length<=60&&!/[!?]/.test(gap)&&!WEEKDAY.test(gap.replace(WEEKDAY_LAST,''));});
  }
  // A text without its obsolete clauses ('' when nothing is left). "15. Oktober" is a date, not the end of a sentence; a part that is
  // taken out takes its separator with it, and a text that began with a capital letter still does.
  const CLAUSE_END=/\s*[;·]\s*|[.!?]\s+(?=[A-ZÀ-ÖØ-Þ“"«])/gu,MONTH_NEXT=new RegExp(`^(?:${MONTH_RE})(?![\\p{L}])`,'iu');
  function withoutPastNotices(text,today) {
    if(typeof text!=='string'||!text)return text;
    const parts=[];let start=0,sep='';
    for(const m of text.matchAll(CLAUSE_END)){
      const sentence=/[.!?]/.test(m[0][0]);
      if(sentence&&m[0][0]==='.'&&/\d$/.test(text.slice(0,m.index))&&MONTH_NEXT.test(text.slice(m.index+m[0].length)))continue;
      parts.push({sep,clause:text.slice(start,m.index+(sentence?1:0))});sep=sentence?m[0].slice(1):m[0];start=m.index+m[0].length;
    }
    parts.push({sep,clause:text.slice(start)});
    let out='',pending=null,dropped=false;
    for(const p of parts){
      if(pastNotice(p.clause,today)){dropped=true;if(pending===null)pending=p.sep;continue;}
      const joined=out?pending??p.sep:'';
      // What follows a taken-out clause starts a sentence when the text before it ended one (or began with a capital itself).
      out+=joined+(pending!==null&&(out?/[.!?]$/.test(out):/^\p{Lu}/u.test(text))?p.clause.replace(/^\p{Ll}/u,c=>c.toUpperCase()):p.clause);pending=null;
    }
    if(!dropped)return text;
    if(/[.!?]$/.test(text)&&out&&!/[.!?]$/.test(out))out+='.';
    return out;
  }
  // The card as the visitor reads it today: the same card, or a copy without the obsolete clauses in the texts a notice can stand in
  // (introduction, schedule, good-to-know, practical conditions and warnings, what was checked, what is left to confirm). A text that
  // would be left empty stays, except in a list, where the entry goes. The key `english` of a translated card is kept.
  function current(a,today) {
    if(!a||!validDate(today))return a;
    let changed=false;
    const text=(value,keep)=>{const out=withoutPastNotices(value,today);if(out===value||(!out&&keep))return value;changed=true;return out;};
    const list=items=>Array.isArray(items)?items.map(item=>text(item)).filter(Boolean):items;
    const copy={...a,intro:text(a.intro,true),schedule:text(a.schedule,true),notes:list(a.notes)};
    if(a.practical)copy.practical=Object.fromEntries(Object.entries(a.practical).map(([key,value])=>[key,key==='warnings'?list(value):value&&typeof value.text==='string'?{...value,text:text(value.text)}:value]));
    if(a.research)copy.research={...a.research,findings:(a.research.findings||[]).map(f=>({...f,text:text(f.text)})).filter(f=>f.text),remaining:list(a.research.remaining||[])};
    if(!changed)return a;
    if(a.english)Object.defineProperty(copy,'english',{value:a.english});
    return copy;
  }
  // ---- The first screen of a card ----
  // What the English card says in words, as values the interface can word in any language. Nothing is guessed: without a match there is
  // nothing, and the card's own text is shown. The rules read wording, never a card's id.
  const COUNT_WORDS=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve'];
  const countOf=text=>/^\d+$/.test(text)?Number(text):Math.max(0,COUNT_WORDS.indexOf(String(text).toLowerCase()));
  const listParts=text=>text.replace(/[.\s]+$/,'').split(/\s*,\s*|\s+(?:and|und|et)\s+/).filter(Boolean);
  // "Six age groups: 4–12 months, … and 4–5 years.", also "4 months to 5 years, in six age-group slots: …": the groups with their times of the schedule, "09:50" or "09:50–10:20".
  // [{label, english, time}], [] when a number does not agree; the labels are the shown card's own words. time '' unless every group has one.
  function ageGroups(a) {
    const english=(a.english||a),head=String(english.age??'').match(/^(?:[^:]*\bin )?(\w+) age(?:-group slots| groups):\s*(.+)$/i);
    if(!head)return [];
    const names=listParts(head[2]),own=listParts(String(a.age??'').replace(/^[^:]*:\s*/,''));
    if(names.length<2||countOf(head[1])!==names.length||own.length!==names.length)return [];
    const times=groupTimes(String(english.schedule??''),names);
    return names.map((name,i)=>({label:own[i],english:name,time:times[i]||''}));
  }
  const SPAN=String.raw`(\d{1,2}:\d\d)(?:\s*(?:[–-]|to|until)\s*(\d{1,2}:\d\d))?(?!\d)`,SPANS=SPAN.replaceAll('(\\d','(?:\\d');
  const spanOf=(start,end='')=>{const [from,to]=[start,end].map(text=>text&&text.padStart(5,'0'));return validTime(from)&&(!to||validTime(to)&&to>from)?from+(to?'–'+to:''):null;};
  // The time of each group, in the order of the names: written next to the group's name ("4–12 months 09:50–10:20", "09:50–10:20 (4–12 months)")
  // or as one list for all groups in the same order ("starting at 09:50, … and 12:45", also with "ending at …"). [] when a group has none, a
  // group has two, a time is impossible or two ways of reading disagree: a wrong hour is worse than none.
  function groupTimes(text,names) {
    const list=word=>{const m=text.match(new RegExp(String.raw`\b${word} (${SPANS}(?:(?:, and |, | and )${SPANS})+)`,'i'));return m?[...m[1].matchAll(new RegExp(SPAN,'g'))].map(x=>[x[1],x[2]||'']):null;};
    const beside=names.map(name=>{
      const [,from,to,unit]=name.match(/^(\d+)\s*[–-]\s*(\d+) (month|year)s$/)||[];
      if(!unit)return {after:[],before:[]};
      const own=String.raw`(?<![\d:–-])${from}\s*(?:[–-]|to)\s*${to}[\s-]${unit}s?(?: old)?`,read=source=>[...text.matchAll(new RegExp(source,'gi'))].map(x=>[x[1],x[2]||'']);
      return {after:read(String.raw`${own}(?: group)?\)?\s*(?::|\(|–|\bat\b|\bfrom\b)?\s*${SPAN}`),before:read(String.raw`(?<![\d:–-])${SPAN}\s*(?::|\(|\bfor\b(?: the)?)?\s*${own}`)};
    });
    const starts=list('(?:starting|age groups) at')||list('age groups from'),ends=list('ending at'),ways=[];
    if(starts?.length===names.length){
      if(ends&&(ends.length!==names.length||[...starts,...ends].some(x=>x[1])))return [];
      ways.push(starts.map((x,i)=>ends?[x[0],ends[i][0]]:x));
    }
    for(const side of ['after','before']){
      const found=beside.map(group=>group[side]);
      if(found.every(times=>times.length))ways.push(found.map(times=>times.length===1?times[0]:['']));
    }
    const read=ways.map(way=>way.map(([start,end])=>spanOf(start,end)));
    return read.length&&read.every(way=>way.every((time,i)=>time&&time===read[0][i]))?read[0]:[];
  }
  // Some of several groups had no place when the page was read ("On 2026-12-29 the course page showed the 4–12 months and 12–18 months groups
  // as full and the other four groups with free places"): {date, groups, total, text}. It is never said of the whole course, and how many
  // places the others had is not repeated: such a number is out of date within hours. groups: those the notes call full, as ageGroups names
  // them; [] when the date, a name or a count does not agree, so that no group is marked on a guess. date '' without one date; text is the note.
  const IS_FULL='(?:was|were|is|are|as)(?: (?:marked|shown|listed)(?: as)?)? (?:now |currently )?(?:full|fully booked|sold out)\\b',PART_FULL=new RegExp('\\b'+IS_FULL,'i');
  const NO_GROUP_FULL=new RegExp('\\b(?:no|none of the|neither of the) (?:\\w+ ){0,3}'+IS_FULL,'i'),IF_FULL=/\b(?:if|when|once|unless) (?:the|a|this) (?:group|session)\b/i;
  const GROUP_NAME=String.raw`\d+\s*(?:[–-]|to)\s*\d+(?: (?:months|years))?`,GROUP_NAMES=`${GROUP_NAME}(?:(?:, and |, | and )${GROUP_NAME})*`;
  const NAMED_FULL=new RegExp(`\\b(?:the (${GROUP_NAMES})(?: age(?:-group)?)?(?: groups?| slots?| group slots?)|(?:groups?|slots?) (${GROUP_NAMES})) ${IS_FULL}`,'gi'),ALL_FULL=new RegExp(`(?<!\\b(?:not|almost|nearly) )\\ball (?:(?:the|of the) )?(?:(\\w+) )?(?:age(?:-group)? )?(?:groups|slots|group slots) ${IS_FULL}`,'gi');
  // "showed two age groups as fully booked: 4–12 months (Saturday 9 January, 09:50) and 12–18 months (…)": the names follow, as many as counted.
  const NAME_NOTED=`${GROUP_NAME}(?: \\([^()]*\\))?`,LISTED_FULL=new RegExp(`\\b(\\w+) (?:age(?:-group)? )?(?:groups?|slots?|group slots?) (${IS_FULL}): (${NAME_NOTED}(?:(?:, and |, | and )${NAME_NOTED})*)(?=[.;]|$)`,'gi');
  const namesFirst=text=>text.replace(LISTED_FULL,(whole,count,state,list)=>{const names=list.replace(/ \([^()]*\)/g,'');return countOf(count)===listParts(names).length?`the ${names} groups ${state}`:whole;});
  function fullGroups(note,groups) {
    const text=namesFirst(note);
    const plain=name=>name.replace(/\s*(?:[–-]|to)\s*/,'–'),out=new Set(),named=[...text.matchAll(NAMED_FULL)],all=[...text.matchAll(ALL_FULL)];
    if(!groups.length||named.length+all.length!==(text.match(new RegExp(PART_FULL,'gi'))||[]).length)return [];
    for(const m of all){if(m[1]&&countOf(m[1])!==groups.length)return [];groups.forEach(g=>out.add(g));}
    for(const m of named){
      let unit=''; // "the 4–12 and 12–18 months groups": the unit stands with the last name
      for(const name of listParts(m[1]||m[2]).reverse()){
        unit=name.match(/ (?:months|years)$/i)?.[0]||unit;
        const found=groups.filter(g=>unit&&plain(g.english)===plain(name.replace(/ (?:months|years)$/i,'')+unit.toLowerCase()));
        if(found.length!==1)return [];
        out.add(found[0]);
      }
    }
    const others=text.match(/\bother (\w+) (?:age(?:-group)? )?(?:groups|slots|group slots)\b/i);
    return others&&countOf(others[1])+out.size!==groups.length?[]:groups.filter(g=>out.has(g));
  }
  // The day the page was read: "on 2026-12-29" or a sentence that opens with "On 29 December 2026". Any other day of the text ("the page for
  // 9 January 2027") may be a day of the course.
  const readDays=text=>[...text.matchAll(/\bon (20\d\d-\d\d-\d\d)\b/gi)].map(m=>m[1]).concat([...text.matchAll(/(?:^|[.;]\s+)On (\d{1,2}) ([A-Z][a-z]+) (20\d\d)\b/g)].map(m=>`${m[3]}-${String(MONTHS[m[2].toLowerCase()]||0).padStart(2,'0')}-${m[1].padStart(2,'0')}`));
  function groupFull(a,today='') {
    if(a.format==='self'||full(a))return null;
    const english=(a.english||a).notes||[],hits=english.map((text,i)=>i).filter(i=>PART_FULL.test(english[i])&&!IF_FULL.test(english[i])&&!NO_GROUP_FULL.test(english[i]));
    if(!hits.length)return null;
    const days=hits.map(i=>[...new Set(readDays(english[i]))]),one=days.every(list=>list.length===1&&list[0]===days[0][0])&&validDate(days[0][0])?days[0][0]:'',date=today&&one>today?'':one; // a day to come is no day of reading
    const groups=ageGroups(a),found=hits.map(i=>fullGroups(english[i],groups)),sure=date&&found.every(list=>list.length);
    return {date,groups:sure?groups.filter(g=>found.some(list=>list.includes(g))):[],total:groups.length,text:a.notes?.length===english.length?a.notes[hits[0]]:''};
  }
  // Several sessions of one day are one date.
  const countDays=events=>new Set(events.map(e=>e.date)).size;
  // After this many days what was seen of the free places is said as past.
  const PLACES_DAYS=14;
  // "Saturday 9 January (year not printed): …": a start with a weekday and a day but no year. {weekday 1-7, day, month}.
  function undatedStart(a) {
    const m=String((a.english||a).schedule??'').match(/^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day (\d{1,2}) ([A-Z][a-z]+) \(year not \w+\)/);
    return m&&MONTHS[m[3].toLowerCase()]?{weekday:['Mon','Tues','Wednes','Thurs','Fri','Satur','Sun'].indexOf(m[1])+1,day:Number(m[2]),month:MONTHS[m[3].toLowerCase()]}:null;
  }
  // The amount of a course price and the number of its lessons, when the first sentence of the price names one of each: "CHF 560 / 14 lessons",
  // "CHF 324.00 for a 12-lesson course", "CHF 198.00 … for the course 'Babyschwimmen (11x)' (11 lessons)".
  function blockPrice(a) {
    if(priceUnit(a)!=='course')return null;
    const text=String((a.english||a).price??'').split(/;|(?<=[a-z)])\.\s/)[0],amounts=text.match(/\bCHF\s*\d/g)||[],m=text.match(/^CHF (\d+(?:\.\d\d)?)(?:\.[-–])?(?=\s)/);
    const n=new Set([...text.matchAll(/(\d+)[\s-](?:lessons?|sessions?|classes)\b/g)].map(x=>Number(x[1])));
    return m&&amounts.length===1&&n.size===1&&[...n][0]>1?{amount:Number(m[1]),n:[...n][0]}:null;
  }
  // "Trial: 3 lessons for CHF 50": what a block of trial lessons costs.
  function trialPrice(a) {
    const m=a.practical?.trial?.value===true&&String((a.english||a).price??'').match(/\bTrial: (\d+) (?:lessons|sessions) for CHF (\d+(?:\.\d\d)?)/);
    return m?{n:Number(m[1]),amount:Number(m[2])}:null;
  }
  // How many trial lessons need no booking (access 'trial'); 0 when the card names no number.
  function trialCount(a) {
    const m=String((a.english||a).practical?.trial?.text??'').match(/^(\w+) trial (?:lessons|sessions)\b/i);
    return m?countOf(m[1]):0;
  }
  // What enrolling binds a family to, as keys: a certificate, payment ahead, no money back, renewal by default.
  const TERM_WORDS={certificate:/\bmedical certificate\b[^.]*\b(?:must|required|needed)\b/i,advance:/\bpayable in advance\b/i,refund:/\bnon-refundable\b/i,renew:/\brenews (?:automatically|by default)\b|\botherwise (?:it )?renews\b/i};
  function termKeys(a) {
    if(a.format==='self')return [];
    const english=a.english||a,p=english.practical||{},text=[english.price,p.booking?.text,p.commitment?.text,p.costNote?.text,...english.notes||[]].join(' ');
    return Object.keys(TERM_WORDS).filter(key=>TERM_WORDS[key].test(text));
  }
  // What stands against a trip, in the card's own warnings and schedule: a reported closure, works, a group nobody knows to be running.
  // The position of the warning, so that the shown card's own words are used; -1 without one.
  const OBSTACLE=/\bdo not plan a visit\b|\brenovation\b|\bnot confirmed that the group\b|\bconfirm that the group is running\b/i;
  const obstacle=a=>((a.english||a).practical?.warnings||[]).findIndex(text=>OBSTACLE.test(text));
  const closedNow=a=>/\bcurrently closed\b/i.test(String((a.english||a).schedule??''));
  // "Places are shown per age group on the course page; check the page …": says once more what the notice about the places says.
  const repeatsPlaces=text=>/\bplaces\b.*\bper (?:\w+ )?group\b.*\bcheck\b/i.test(String(text??''));
  const noPlaces=text=>FULL.test(String(text??''));
  const admissionKeys=['dropin','reservation','course','unknown'];
  function admission(a) {
    const {booking,commitment}=visitConditions(a);
    // A published course lesson is never an invitation to join an ongoing group.
    if(a.priceKind==='course'||commitment===true)return 'course';
    if(booking===false)return 'dropin';
    if(scenario(a)==='event'&&booking===true)return 'reservation';
    return 'unknown';
  }
  // The organiser says that one session cannot be had on its own, and no trial is offered: no first visit to suggest unasked. It is no
  // statement about a course: that is access 'course' (commitment or a course price).
  const noSingleVisit=a=>{const {singleVisit,trial}=visitConditions(a);return singleVisit===false&&trial!==true;};
  // A booking deadline the English card states for certain: {date} (the whole day still counts) or {hours} before a session; null otherwise.
  // Only these exact sentences are read: when registration opens, or what is optional, is no deadline.
  const EN_MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
  function textDeadline(booking) {
    const text=String(booking.text??'').trim(),by=text.match(/^Registration (?:is )?required by (\d{1,2}) ([A-Z][a-z]+) (20\d\d)\.?$/);
    if(by){
      const date=`${by[3]}-${String(EN_MONTHS.indexOf(by[2])+1).padStart(2,'0')}-${by[1].padStart(2,'0')}`;
      return validDate(date)?{date}:null;
    }
    const lead=text.match(/^Register with the group leader no later than (\d{1,3}) hours in advance\.?$/);
    return lead&&Number(lead[1])>0?{hours:Number(lead[1])}:null;
  }
  // practical.deadline.value, a fresh copy in one of three exact shapes; anything else, a doubtful entry of a list included, is null.
  // {date}: the whole Swiss day counts. {hours}: elapsed hours before the start. {sessions}: one rule for each session named by its date and
  // start, by a day and a clock time (null: the whole day counts); it says nothing about any other session.
  const onlyKeys=(value,keys)=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
  function deadlineValue(value) {
    if(onlyKeys(value,['date']))return validDate(value.date)?{date:value.date}:null;
    if(onlyKeys(value,['hours']))return Number.isInteger(value.hours)&&value.hours>0&&value.hours<=999?{hours:value.hours}:null;
    if(!onlyKeys(value,['sessions'])||!Array.isArray(value.sessions)||!value.sessions.length)return null;
    // Unique and ordered by date and start, as editorial/visit-conditions.mjs requires.
    let previous='';
    const sessions=[];
    for(const s of value.sessions){
      if(!onlyKeys(s,['date','start','by','time'])||!validDate(s.date)||!validTime(s.start)||!validDate(s.by)||s.by>s.date||!(s.time===null||validTime(s.time))||s.by===s.date&&s.time!==null&&s.time>s.start||s.date+' '+s.start<=previous)return null;
      previous=s.date+' '+s.start;sessions.push({date:s.date,start:s.start,by:s.by,time:s.time});
    }
    return {sessions};
  }
  // The six conditions of a first visit, each null when nobody states it; none is concluded from another, a price or a missing text.
  // singleVisit: one session can be had on its own. checkPlaces: the organiser asks to check availability (never that places are free).
  // Without the key practical.deadline, the two exact booking sentences (textDeadline) still count, marked derived:true; with the key,
  // also with null, only its value does. A deadline needs booking true. The English card decides.
  // Older checked wording that says one of two conditions outright. Whole sentences only: a price, a missing subscription or a near miss
  // says nothing.
  const SINGLE_WORDING=new Set(["Drop-in attendance; donation at the family's discretion",'Free single visit','Separate free sessions',
    'Individual sessions, no course to buy','Individual sessions, no need to buy a course','Free standalone session']);
  const PLACES_WORDING=['Availability is shown per age group and can change, so check the page for the group you want.',
    'Availability changes, so please check the registration page for current places in both levels.'];
  // The conditions read that way. A practical key of the same name, also with null, takes its place.
  function legacyConditions(card) {
    const p=card.practical||{},c=p.commitment,read={};
    if(p.singleVisit===undefined&&c?.value===false&&validDate(c.checked)&&/^https?:\/\/\S+$/i.test(c.source||'')&&SINGLE_WORDING.has(c.text))read.singleVisit=true;
    if(p.checkPlaces===undefined&&(card.notes||[]).some(note=>PLACES_WORDING.some(words=>note===words||String(note).endsWith('. '+words))))read.checkPlaces=true;
    return read;
  }
  // The names of the conditions that visitConditions took from older wording.
  const derivedConditions=a=>Object.keys(legacyConditions(a.english||a));
  function visitConditions(a) {
    const card=a.english||a,p=card.practical||{},yesNo=key=>typeof p[key]?.value==='boolean'?p[key].value:null,booking=yesNo('booking'),legacy=legacyConditions(card);
    let deadline=null;
    if(booking===true){
      if(p.deadline!==undefined)deadline=deadlineValue(p.deadline?.value);
      else {const read=textDeadline(p.booking);deadline=read&&{...read,derived:true};}
      // A rule of one session counts only where exactly one date of the card has that day and start.
      if(deadline?.sessions){
        const sessions=deadline.sessions.filter(s=>(card.events||[]).filter(e=>e.date===s.date&&e.start===s.start).length===1);
        deadline=sessions.length?{sessions}:null;
      }
    }
    return {singleVisit:legacy.singleVisit??yesNo('singleVisit'),booking,deadline,commitment:yesNo('commitment'),trial:yesNo('trial'),checkPlaces:legacy.checkPlaces??yesNo('checkPlaces')};
  }
  function bookingDeadline(a) {
    const {deadline}=visitConditions(a);
    if(!deadline)return null;
    const {derived,...due}=deadline;
    return due;
  }
  // The rule for one session: {date} or {hours} for every session, {by,time} for the one a list names, null when nothing is said of it.
  function sessionDeadline(a,date,start) {
    const due=bookingDeadline(a);
    if(!due?.sessions)return due;
    const own=due.sessions.find(s=>s.date===date&&s.start===start);
    return own?{by:own.by,time:own.time}:null;
  }
  // The English card asks for enrolment of the child by form, or names its price as a club membership: not something to just turn up to.
  const ENROLMENT=/^Enrol?lment is done with a form, one form per child\b/i,MEMBERSHIP=/^CHF \d+(?:\.\d\d)?(?: (?!(?:no|not|without)\b)[\p{L}-]+)? membership contribution\b/iu;
  // A group's weekly schedule without dated sessions, where nothing says one may come without booking, on trial or without committing.
  // An explicit practical.singleVisit, either way, takes the place of this guess.
  const singleVisitUnknown=a=>a.format==='group'&&a.days.length>0&&!a.events.length&&visitConditions(a).singleVisit===null
    &&a.practical?.booking?.value!==false&&a.practical?.trial?.value!==true&&a.practical?.commitment?.value!==false;
  // What keeps such a group from being a single visit: 'form' (enrolment), 'fee' (membership), '' neither. A free card is never held back.
  function enrolmentGate(a) {
    const english=a.english||a,booking=english.practical?.booking;
    if(a.priceKind==='free'||!singleVisitUnknown(a))return '';
    return booking?.value===true&&ENROLMENT.test(booking.text??'')?'form':MEMBERSHIP.test(english.price??'')?'fee':'';
  }
  const bookingStateKeys=['unconfirmed','requested','confirmed','notneeded','cancelled'];
  const outcomeKeys=['','repeat','consider','skip'];
  const validDate=value=>typeof value==='string'&&/^20\d{2}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
  const validTime=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  const trimText=(value,max)=>typeof value==='string'?value.slice(0,max):'';
  const maxVisits=200;
  // Only a plan made from a published session has a baseline. Compare the source
  // card, never a translated address or a position in the current dates array.
  function sessionPlan(card,event) {
    return {activity:card.id,date:event.date,time:event.start||'',eventVenue:eventAddress(card,event),eventEnd:event.end||''};
  }
  function sessionChanged(card,v) {
    return typeof v.eventVenue==='string' && (['closed','excluded'].includes(card.status) ||
      !card.events.some(e=>e.date===v.date&&(e.start||'')===v.time&&((e.end||'')===v.eventEnd||e.derivedEnd&&v.eventEnd==='')&&eventAddress(card,e)===v.eventVenue));
  }
  function plannedVisitId(visits,{activity,date,time},except=null) {
    if (!date) return null;
    return Object.keys(visits).find(id=>{
      const v=visits[id];
      return id!==except&&v.activity===activity&&v.date===date&&v.time===time&&v.booking!=='cancelled';
    }) || null;
  }
  function validateVisits(raw,allowed) {
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return {};
    const entries=Object.entries(raw).filter(([id,v])=>/^v-[a-z0-9-]{1,60}$/.test(id)&&v&&allowed.has(v.activity));
    if(entries.length>maxVisits)throw fail('visits.limit','More than 200 visits. Import cancelled, existing records unchanged.');
    return Object.fromEntries(entries.map(([id,v])=>[id,{
      activity:v.activity,date:validDate(v.date)?v.date:'',time:validTime(v.time)?v.time:'',
      ...(validDate(v.date)&&typeof v.eventVenue==='string'?{eventVenue:trimText(v.eventVenue,500),eventEnd:validTime(v.eventEnd)||v.eventEnd==='24:00'?v.eventEnd:''}:{}),
      booking:bookingStateKeys.includes(v.booking)?v.booking:'unconfirmed',
      reply:trimText(v.reply,2000),bring:trimText(v.bring,1000),observations:trimText(v.observations,3000),outcome:outcomeKeys.includes(v.outcome)?v.outcome:'',
      attendance:attendanceKeys.includes(v.attendance)?v.attendance:'',usefulness:usefulnessKeys.includes(v.usefulness)?v.usefulness:'',information:informationKeys.includes(v.information)?v.information:'',
      ...Object.fromEntries(Array.from({length:20},(_,i)=>['pack'+i,v['pack'+i]===true]))
    }]));
  }
  function mergeVisits(latest,current,baseline) {
    const result=structuredClone(latest||{});
    for(const [id,visit] of Object.entries(current||{})){
      for(const [key,value] of Object.entries(visit))if(value!==baseline?.[id]?.[key]){
        result[id]??={};result[id][key]=value;
      }
    }
    return result;
  }
  // What a saved card is compared against later. Values are language-neutral (card content, codes, empty strings), so changing
  // the interface language never looks like a change. rev marks this layout; older snapshots are dropped and re-taken.
  const trackedFieldKeys=['price','schedule','address','age','parent','languages','status','events','conditions'];
  const SNAPSHOT_REV=2;
  function snapshot(a,date) {
    return {date,rev:SNAPSHOT_REV,fields:{price:a.price,schedule:a.schedule,address:address(a),age:a.age,parent:a.parentDetails||a.parent,languages:a.languages.slice().sort().join(', '),status:a.status,
      events:a.events.map(e=>[e.date,e.start||'',e.derivedEnd?'':e.end||'',e.title||'',eventAddress(a,e)].join(' ')).sort().join('\n'),
      conditions:visit(a).filter(c=>c.key!=='parent').map(c=>c.key+': '+c.text).join('\n')
    }};
  }
  function validateTracked(raw,allowed) {
    if(!raw||typeof raw!=='object'||Array.isArray(raw))return {};
    return Object.fromEntries(Object.entries(raw).filter(([id,v])=>allowed.has(id)&&v&&v.rev===SNAPSHOT_REV&&validDate(v.date)&&v.fields&&trackedFieldKeys.every(k=>typeof v.fields[k]==='string')).map(([id,v])=>[id,{date:v.date,rev:SNAPSHOT_REV,fields:Object.fromEntries(trackedFieldKeys.map(k=>[k,v.fields[k].slice(0,12000)]))}]));
  }
  function changes(a,previous) {
    if(!previous)return [];
    const current=snapshot(a,previous.date);
    // A snapshot taken before 27 December 2026 may hold a placeholder as the address, on the card and at the end of its session lines.
    const before=key=>key==='address'&&addressPlaceholder(previous.fields[key])?'':key==='events'?previous.fields[key].split('\n').map(line=>line.replace(/(?:address to be confirmed|visit address not published)$/i,'')).sort().join('\n'):previous.fields[key];
    return trackedFieldKeys.filter(key=>before(key)!==current.fields[key]).map(key=>({key,before:before(key),after:current.fields[key]}));
  }
  // The sources a list shows (views.js, public-pages.mjs): those that still lead to a page, one for each page reached; a card's own
  // address goes before one that only stands in for it. With no page left, all of them, so that the list can say so. liveURL gives where
  // an address leads now, '' for a page that is gone. The card's data keeps every source. A repeated one (forParents) is never listed.
  function listedSources(sources,liveURL) {
    const once=sources.filter(s=>!s.repeated),live=once.filter(s=>liveURL(s.url)),pages=new Map();
    for(const s of live.length?live:once) {
      const page=liveURL(s.url)||s.url,kept=pages.get(page);
      if(!kept||(kept.url!==page&&s.url===page))pages.set(page,s);
    }
    return [...pages.values()];
  }
  // A source that an approved check added is labelled after its finding (regions.js), which can be the name of a card field
  // ("Additional check: practical.booking"): code, not a title. Lists show the generic "Source" for it. label: the English one. The
  // record keeps the label, as translations and courseFlyer are matched against it.
  const technicalSource=label=>/^Additional check: (?:practical\.[A-Za-z]+|intro|parentDetails|age|schedule|price|address|languages|format|events|notes)$/.test(String(label??''));
  // ---- A newer course flyer, and lesson ends that follow from it ----
  // Both are for what a parent is shown. The record itself, its evidence and its hashes stay as they are.
  // Read by pattern, not with URL: the build and the plain pages run this file without it. A login in the address is not accepted.
  const pdfAddress=url=>{
    const m=String(url??'').match(/^https:\/\/([a-z0-9.-]+(?::\d+)?)\/[^\s?#\\]*\.pdf(?:[?#]\S*)?$/i);
    return m?{origin:m[1].toLowerCase()}:null;
  };
  // The one dated course flyer that both the booking rule and the course payment rest on, and the card's earlier PDF source (`old`, its
  // first source; the same address once the flyer is listed itself). The only other PDF source allowed is the flyer itself, as an
  // approved check appends it to the sources (`added`; editorial/workflow.mjs applyDraftRecord). null whenever anything is missing,
  // broken or could be read two ways.
  function courseFlyer(a,links) {
    const p=a.practical||{},booking=p.booking,commitment=p.commitment,url=booking?.source,checked=booking?.checked;
    if(a.priceKind!=='course'||booking?.value!==true||commitment?.value!==true||commitment.source!==url||commitment.checked!==checked)return null;
    const flyer=pdfAddress(url),pdfs=(a.sources||[]).filter(s=>/\.pdf(?:[?#]|$)/i.test(s.url)),old=pdfs[0]?.url;
    // The label is read on the English card: the shown one may be translated.
    const added=pdfs.length===2&&old!==url&&pdfs[1].url===url&&String((a.english||a).sources[a.sources.indexOf(pdfs[1])]?.label).startsWith('Additional check: ');
    if(!flyer||links[url]||!(pdfs.length===1||added)||a.sources[0]!==pdfs[0]||pdfAddress(old)?.origin!==flyer.origin)return null;
    // A recent edition: not checked long before the card was, and its dates reach to the day it was checked or beyond.
    if(!validDate(checked)||!validDate(a.checked)||checked<addDays(a.checked,-STALE_CHECK_DAYS))return null;
    if(!(a.scheduleValidThrough>=checked||a.events.some(e=>e.date>=checked)))return null;
    const official=(a.research?.findings||[]).filter(f=>f.kind==='official').map(f=>f.url);
    if(!official.includes(url)||official.some(other=>other!==url&&other!==old&&pdfAddress(other)?.origin===flyer.origin))return null;
    if(Object.values(p).some(f=>old!==url&&f?.source===old&&f.checked>checked))return null;
    return {url,old,checked,added};
  }
  // The end of each lesson, only when the flyer itself states the exact length of one lesson and nothing on the card says otherwise.
  // null: no end is derived, for any session.
  function lessonEnds(a,flyer) {
    const english=a.english||a,duration=english.practical?.duration,minutes=duration?.value,events=a.events;
    if(!flyer||!['group','individual'].includes(a.format)||!Number.isInteger(minutes)||minutes<1||minutes>240)return null;
    if(duration.text!==`Each lesson lasts ${minutes} minutes.`||duration.source!==flyer.url||duration.checked!==flyer.checked)return null;
    // One lesson a day, each with a start and none with an end, all of one kind (a lesson number in the title aside).
    if(!events.length||events.some(e=>!validDate(e.date)||!validTime(e.start)||e.end))return null;
    if(new Set(events.map(e=>e.date)).size!==events.length||new Set(events.map(e=>String(e.title||'').replace(/\d+/g,''))).size!==1)return null;
    const texts=[english.schedule,english.price,...english.notes||[],...(english.research?.findings||[]).map(f=>f.text),...(english.events||events).map(e=>e.title)].join('\n');
    const LENGTH=/(\d+)(?:\s*(?:[–-]|to|or)\s*(\d+))?[\s-]*min(?:ute)?s?[\s-]+(?:swimming )?(?:lessons?|sessions?|class(?:es)?)\b|\b(?:lessons?|sessions?|class(?:es)?) (?:lasts?|is|are|of|takes?) (?:about |around |approximately )?(\d+)(?:\s*(?:[–-]|to|or)\s*(\d+))?\s*min/gi;
    if([...texts.matchAll(LENGTH)].some(m=>m.slice(1).some(n=>n!==undefined&&Number(n)!==minutes)))return null;
    const spans=[...String(english.schedule??'').matchAll(/(\d{1,2}:\d\d)\s*(?:[–-]|to|until)\s*(\d{1,2}:\d\d)/g)];
    if(spans.some(m=>clockMinutes(m[2])-clockMinutes(m[1])!==minutes))return null;
    const ends=events.map(e=>clockMinutes(e.start)+minutes);
    if(ends.some(end=>end>=24*60))return null;
    return events.map((e,i)=>({...e,end:[Math.floor(ends[i]/60),ends[i]%60].map(n=>String(n).padStart(2,'0')).join(':'),derivedEnd:true}));
  }
  // The card as a parent gets it: the newer flyer in the place of the old one (supersededFlyer names the old address, so that no link
  // leads there), and derived lesson ends (marked derivedEnd). The replaced source is marked replaced: its label names the old flyer, so
  // lists show a generic one instead (the label itself stays, as it is part of what a translation is matched against). Where the flyer
  // is also listed further down, the replaced source is marked repeated and lists leave it out, so the flyer stands once, under its own
  // label. It keeps its place: translations name sources by position.
  // The same card when neither applies. links: data-links.js.
  function forParents(a,links=window.MINITANDEM_LINKS||{}) {
    const flyer=a&&courseFlyer(a,links);
    if(!flyer)return a;
    const newer=flyer.old!==flyer.url,events=lessonEnds(a,flyer);
    if(!newer&&!events)return a;
    const copy={...a,...(events?{events}:{}),...(newer?{supersededFlyer:flyer.old,sources:a.sources.map((s,i)=>i?s:{...s,url:flyer.url,replaced:true,...(flyer.added?{repeated:true}:{})})}:{})};
    if(a.english)Object.defineProperty(copy,'english',{value:a.english});
    return copy;
  }
  window.MinitandemPlanning={forParents,listedSources,technicalSource,ageGroups,groupFull,countDays,PLACES_DAYS,undatedStart,blockPrice,trialPrice,trialCount,termKeys,obstacle,closedNow,repeatsPlaces,noPlaces,access,terms,repeatsTerms,priceUnit,byYear,entryRules,repeatsRule,ageRecommended,MONTHS_UNTIL_AGE,ageOfMonths,ageMonths,ageYear,maxInMonths,ageWithin,ageInside,ageKilos,addressPlaceholder,hasAddress,address,samePlace,variedAddress,addressByDate,eventAddress,placeTarget,destination,visitPlace,STALE_CHECK_DAYS,checkAge,checkStale,scenario,range,matches,needKeys,matchesNeeds,ended,matchesWhen,facilityKeys,attendanceKeys,usefulnessKeys,informationKeys,warnings,ageUncertain,ageFrom,agePart,ageAssumed,ageWeight,visit,visitFieldKeys,shareIds,shareURL,familyPrice,matchReasons,pastNotice,withoutPastNotices,noticeDays,current,admission,admissionKeys,visitConditions,derivedConditions,noSingleVisit,sessionDeadline,bookingDeadline,singleVisitUnknown,enrolmentGate,bookingStateKeys,outcomeKeys,validDate,validTime,sessionPlan,sessionChanged,plannedVisitId,validateVisits,mergeVisits,snapshot,validateTracked,changes,trackedFieldKeys,maxVisits,fail};
})();
