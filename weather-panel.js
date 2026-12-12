(() => {
  if (location.protocol !== 'http:' || location.hostname !== '127.0.0.1') return;
  const anchor = document.querySelector('.conditions .weather');
  if (!anchor) return;
  const make = (tag, content, css) => {
    const el = document.createElement(tag);
    if (content !== undefined) el.textContent = content;
    if (css) el.className = css;
    return el;
  };
  const box = make('div', undefined, 'iris-climate');
  const status = make('p', 'Carregando a previsão de Santo André…', 'iris-climate-status');
  status.setAttribute('role','status');
  const content = make('div');
  box.append(status, content);
  anchor.replaceWith(box);
  const clockElement = document.querySelector('.conditions .clock');
  let headlineTemperature;
  if (clockElement) {
    const headline = make('div',undefined,'iris-climate-headline');
    headlineTemperature = make('strong','—','iris-climate-headline-temp');
    headlineTemperature.setAttribute('aria-label','Temperatura indisponível');
    clockElement.before(headline);
    headline.append(clockElement,headlineTemperature);
  }

  const format = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
  const clock = new Intl.DateTimeFormat('en-CA', {
    timeZone:'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit',
    hour:'2-digit', minute:'2-digit', hourCycle:'h23',
  });
  const n = (value, unit) => Number.isFinite(value) ? format.format(value) + unit : 'Indisponível';
  const hhmm = (v) => typeof v === 'string' ? /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(v)?.[2] : undefined;
  const svgNode = (tag, props = {}) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [p,v] of Object.entries(props)) node.setAttribute(p, String(v));
    return node;
  };
  const currentParts = () => Object.fromEntries(clock.formatToParts(new Date()).map(p => [p.type,p.value]));
  const dateKey = p => p.year + '-' + p.month + '-' + p.day;
  let updateMarker = () => {};
  let seasonValue;
  function updateSeason() {
    if (!seasonValue || typeof irisCalendar === 'undefined') return;
    const value=irisCalendar.seasonName(new Date()) ?? 'Indisponível';
    if (seasonValue.textContent!==value) seasonValue.textContent=value;
  }
  let loading = false, retry, forecastDay;

  function timeline(points) {
    const figure = make('figure', undefined, 'iris-climate-timeline');
    const caption = make('figcaption', 'Temperatura prevista por hora');
    const svg = svgNode('svg', { viewBox:'0 0 360 110','aria-hidden':'true',class:'iris-climate-plot' });
    const summary = make('p', '', 'iris-climate-marker-summary');
    const previous = points.map(p => p.temperatureC);
    const low = Math.floor(Math.min(...previous) - 1);
    const high = Math.ceil(Math.max(...previous) + 1);
    const hour = point => Number(hhmm(point.time).slice(0,2));
    const x = h => 29 + h * (314/23);
    const y = value => 80 - (value-low)*52/(high-low);
    function text(value, attrs) {
      const label = svgNode('text',attrs);
      label.textContent=value;
      return label;
    }
    for (const val of [low, high]) {
      svg.append(svgNode('line',{x1:29,x2:343,y1:y(val),y2:y(val),class:'climate-grid-line'}));
      svg.append(text(val+'°',{x:24,y:y(val)+3,'text-anchor':'end'}));
    }
    svg.append(svgNode('polyline',{ points:points.map(p=>x(hour(p))+','+y(p.temperatureC)).join(' '),class:'climate-temp-line' }));
    for (const stamp of [0,4,8,12,16,20,23]) {
      svg.append(text(String(stamp).padStart(2,'0')+'h',{x:x(stamp),y:101,'text-anchor':'middle'}));
    }
    const marker = svgNode('g',{class:'climate-marker',visibility:'hidden'});
    const guide = svgNode('line',{y1:18,y2:84,class:'climate-marker-guide'});
    const dot = svgNode('circle',{r:4,class:'climate-marker-dot'});
    const label = text('',{'text-anchor':'middle',class:'climate-marker-value'});
    marker.append(guide,dot,label);
    svg.append(marker);
    figure.append(caption,svg,summary);
    let lastKey;
    return { figure, refresh(parts) {
      const nowDay=dateKey(parts), currentHour=Number(parts.hour);
      const key=nowDay+':'+currentHour;
      if (key===lastKey) return;
      lastKey=key;
      const current=points.find(p=>p.time.startsWith(nowDay+'T') && hour(p)===currentHour);
      marker.setAttribute('visibility',current?'visible':'hidden');
      if (!current) { summary.textContent='Previsão para a hora atual indisponível.'; return; }
      const px=x(currentHour), py=y(current.temperatureC), value=n(current.temperatureC,' °C');
      guide.setAttribute('x1',px);
      guide.setAttribute('x2',px);
      dot.setAttribute('cx',px);
      dot.setAttribute('cy',py);
      label.setAttribute('x',Math.max(62,Math.min(308,px)));
      label.setAttribute('y',Math.max(13,py-9));
      label.textContent=value;
      summary.textContent=hhmm(current.time)+' · '+value+' previstos';
    }};
  }

  function render(forecast) {
    const { city,current,rainMm,sunrise,sunset,hourly }=forecast;
    const day=dateKey(currentParts());
    const points=hourly.filter(p=>typeof p?.time === 'string' && p.time.startsWith(day+'T') &&
      hhmm(p.time) && Number.isFinite(p.temperatureC)).slice(0,24);
    const metrics=make('dl',undefined,'iris-climate-metrics');
    const pair=(label,value,style)=>{
      const tile=make('div',undefined,'iris-climate-metric'+(style?' '+style:''));
      const details=make('dd',value);
      tile.append(make('dt',label),details);
      metrics.append(tile);
      return details;
    };
    if (headlineTemperature) {
      headlineTemperature.textContent=Number.isFinite(current.temperatureC)?format.format(current.temperatureC)+'°C':'—';
      headlineTemperature.setAttribute('aria-label',Number.isFinite(current.temperatureC)
        ? 'Temperatura atual: '+format.format(current.temperatureC)+' graus Celsius' : 'Temperatura indisponível');
    } else pair('Temperatura',n(current.temperatureC,' °C'));
    pair('Céu',typeof current.condition==='string'?current.condition:'Indisponível');
    pair('Chuva no dia',n(rainMm,' mm'));
    pair('Vento',n(current.windKmh,' km/h'));
    pair('Nascer e pôr do sol',hhmm(sunrise) && hhmm(sunset) ? hhmm(sunrise)+' às '+hhmm(sunset) : 'Indisponível');
    seasonValue=pair('Estação do ano','Indisponível','iris-climate-season');
    updateSeason();
    const source=make('small','Previsão: ','iris-climate-source');
    const credit=make('a','Open-Meteo');
    credit.href='https://open-meteo.com/';
    credit.target='_blank';
    credit.rel='noopener noreferrer';
    source.append(credit);
    const track=points.length?timeline(points):null;
    content.replaceChildren(make('p',city,'iris-climate-city'),metrics,
      track?.figure??make('p','Horários indisponíveis.', 'iris-climate-marker-summary'),source);
    updateMarker=track?.refresh??(()=>{});
    updateMarker(currentParts());
    forecastDay=day;
    status.textContent='';
  }

  async function load() {
    if (loading) return;
    loading=true;
    retry?.remove();
    retry=undefined;
    try {
      const response=await fetch('/api/weather/today',{cache:'no-store',mode:'same-origin',signal:AbortSignal.timeout(10000)});
      if (!response.ok) throw new Error(response.status===404?'old':'unavailable');
      const data=await response.json();
      if (data.state!=='ready' || !data.forecast?.current || !Array.isArray(data.forecast.hourly)) throw new Error();
      render(data.forecast);
    } catch (error) {
      if (headlineTemperature) {
        headlineTemperature.textContent='—';
        headlineTemperature.setAttribute('aria-label','Temperatura indisponível');
      }
      content.replaceChildren();
      seasonValue=undefined;
      updateMarker=()=>{};
      forecastDay=undefined;
      status.textContent=error.message==='old'?'O clima precisa de uma versão mais recente da Íris.':'Previsão indisponível no momento.';
      retry=make('button','Tentar novamente','text-button');
      retry.type='button';
      retry.addEventListener('click',()=>void load());
      status.after(retry);
    } finally { loading=false; }
  }
  void load();
  // Change the time marker independently of network requests; fetch a new forecast at midnight and every ten minutes.
  window.setInterval(()=>{
    const now=currentParts();
    updateMarker(now);
    updateSeason();
    if (forecastDay && forecastDay!==dateKey(now)) void load();
  },30000);
  window.setInterval(()=>void load(),600000);
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) return;
    const now=currentParts();
    updateMarker(now);
    updateSeason();
    if (forecastDay && forecastDay!==dateKey(now)) void load();
  });
})();
