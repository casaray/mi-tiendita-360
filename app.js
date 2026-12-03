/* MI TIENDITA 360 — MVP local-first. Sin dependencias externas. */
(() => {
  'use strict';
  const DB_NAME = 'mi_tiendita_360_db';
  const DB_VERSION = 1;
  const TABLES = ['stores','users','products','sales','movements','cash_sessions','expenses'];
  const $ = (s, root=document) => root.querySelector(s);
  const $$ = (s, root=document) => [...root.querySelectorAll(s)];
  const money = n => new Intl.NumberFormat('es-MX',{style:'currency',currency:'MXN'}).format(Number(n||0));
  const dateTime = d => new Intl.DateTimeFormat('es-MX',{dateStyle:'short',timeStyle:'short'}).format(new Date(d));
  const dateKey = d => { const x=new Date(d); return `${x.getFullYear()}-${String(x.getMonth()+1).padStart(2,'0')}-${String(x.getDate()).padStart(2,'0')}`; };
  const today = () => dateKey(Date.now());
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let db, currentStore=null, currentUser=null, pendingStoreId=null, currentView='dashboard', cart=[], productFilter='', reportFilter='today', deferredInstall=null;
  let cache = {products:[],sales:[],movements:[],sessions:[],expenses:[],users:[]};

  function openDB(){ return new Promise((resolve,reject)=>{
    const req=indexedDB.open(DB_NAME,DB_VERSION);
    req.onupgradeneeded=()=>{ const d=req.result; TABLES.forEach(name=>{ if(!d.objectStoreNames.contains(name)){ const s=d.createObjectStore(name,{keyPath:'id'}); if(name!=='stores') s.createIndex('storeId','storeId',{unique:false}); }}); };
    req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
  }); }
  function reqPromise(req){return new Promise((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
  function txDone(tx){return new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('Operación cancelada'));});}
  async function all(table){const tx=db.transaction(table,'readonly');const data=await reqPromise(tx.objectStore(table).getAll());return data;}
  async function get(table,id){const tx=db.transaction(table,'readonly');return reqPromise(tx.objectStore(table).get(id));}
  async function put(table,item){const tx=db.transaction(table,'readwrite');tx.objectStore(table).put(item);await txDone(tx);return item;}
  async function remove(table,id){const tx=db.transaction(table,'readwrite');tx.objectStore(table).delete(id);await txDone(tx);}
  async function listForStore(table){return (await all(table)).filter(x=>x.storeId===currentStore.id);}
  async function loadCache(){const [products,sales,movements,sessions,expenses,users]=await Promise.all(['products','sales','movements','cash_sessions','expenses','users'].map(listForStore));cache={products,sales,movements,sessions,expenses,users};}
  function toast(message){const el=$('#toast');el.textContent=message;el.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove('show'),2600);}
  async function hashPin(pin,saltHex){
    const enc=new TextEncoder();const salt=saltHex?hexToBytes(saltHex):crypto.getRandomValues(new Uint8Array(16));
    const key=await crypto.subtle.importKey('raw',enc.encode(pin),'PBKDF2',false,['deriveBits']);
    const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:160000,hash:'SHA-256'},key,256);
    return {salt:bytesToHex(salt),hash:bytesToHex(new Uint8Array(bits))};
  }
  const bytesToHex=b=>[...b].map(x=>x.toString(16).padStart(2,'0')).join('');
  const hexToBytes=h=>new Uint8Array((h.match(/.{1,2}/g)||[]).map(x=>parseInt(x,16)));
  async function verifyPin(pin,user){const got=await hashPin(pin,user.pinSalt);return got.hash===user.pinHash;}
  function setGate(html){$('#app').classList.add('hidden');$('#gate').classList.remove('hidden');$('#gate-content').innerHTML=html;}
  async function renderGate(){
    const stores=await all('stores');
    if(pendingStoreId){
      const store=stores.find(s=>s.id===pendingStoreId);if(!store){pendingStoreId=null;return renderGate();}
      const users=(await all('users')).filter(u=>u.storeId===store.id && u.active!==false);
      setGate(`<div class="section-title"><h3>${esc(store.name)}</h3><button class="link-btn" data-gate="back">Cambiar</button></div>
        <form id="login-form"><div class="field"><label>Usuario</label><select name="userId" required>${users.map(u=>`<option value="${esc(u.id)}">${esc(u.name)} · ${u.role==='owner'?'Propietario':'Empleado'}</option>`).join('')}</select></div>
        <div class="field"><label>PIN de acceso</label><input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" minlength="4" maxlength="8" placeholder="Entre 4 y 8 dígitos" required></div>
        <button class="btn full" type="submit">Entrar a mi tiendita</button></form>
        <button class="link-btn" data-gate="new-store">＋ Registrar otro negocio</button>`);
      return;
    }
    if(!stores.length){renderCreateStore();return;}
    setGate(`<p class="eyebrow">TUS NEGOCIOS</p><h3 style="margin:0 0 12px">Selecciona tu tiendita</h3>
      <div class="list">${stores.map(s=>`<button class="list-row" style="width:100%;background:white;border:1px solid var(--line);border-radius:12px;padding:13px;text-align:left" data-store="${esc(s.id)}"><span><strong>🏪 ${esc(s.name)}</strong><small>Entrar al negocio</small></span><b>›</b></button>`).join('')}</div>
      <div class="gate-actions"><button class="btn full" data-gate="new-store">＋ Crear otra tiendita</button></div>`);
  }
  function renderCreateStore(){
    setGate(`<p class="eyebrow">PRIMEROS PASOS</p><h3 style="margin:0 0 5px">Registra tu negocio</h3><p class="muted" style="font-size:12px">Crea el acceso del propietario. Después podrás agregar empleados.</p>
      <form id="create-store-form">
        <div class="field"><label>Nombre de la tiendita</label><input name="storeName" placeholder="Ej. Abarrotes Lupita" maxlength="70" required></div>
        <div class="field"><label>Tu nombre</label><input name="ownerName" placeholder="Nombre del propietario" maxlength="60" required></div>
        <div class="field"><label>Crea tu PIN (4 a 8 números)</label><input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" minlength="4" maxlength="8" required></div>
        <div class="field"><label>Confirma tu PIN</label><input name="pin2" type="password" inputmode="numeric" pattern="[0-9]{4,8}" minlength="4" maxlength="8" required></div>
        <button class="btn full" type="submit">Crear mi tiendita</button>
      </form>
      <div class="notice" style="margin-top:12px">🔐 Tu PIN sirve para entrar a la aplicación en este teléfono. No lo compartas. Los datos se guardan localmente.</div>`);
  }
  async function refresh(){await loadCache();renderCurrent();}
  function showApp(){
    $('#gate').classList.add('hidden');$('#app').classList.remove('hidden');$('#store-label').textContent=currentStore.name;$('#user-menu').textContent=(currentUser.name||'U').slice(0,1).toUpperCase();
    $$('.owner-only').forEach(el=>el.classList.toggle('hidden',currentUser.role!=='owner'));
    renderCurrent();
  }
  function setView(name){if(name==='reports'&&currentUser?.role!=='owner'){toast('Los reportes financieros son exclusivos del propietario');return;}currentView=name;$$('.view').forEach(v=>v.classList.add('hidden'));$(`#view-${name}`).classList.remove('hidden');$$('.nav-item').forEach(b=>b.classList.toggle('active',b.dataset.view===name));renderCurrent();window.scrollTo({top:0,behavior:'smooth'});}
  function renderCurrent(){if(!currentStore||!currentUser)return;const f={dashboard:renderDashboard,sales:renderSales,products:renderProducts,cash:renderCash,reports:renderReports,settings:renderSettings};(f[currentView]||renderDashboard)();}
  const pageHead=(title,subtitle,action='')=>`<div class="page-head"><div><h2>${title}</h2><p>${subtitle}</p></div>${action}</div>`;
  function openModal(title,body){$('#modal-root').innerHTML=`<div class="modal-backdrop" data-close-backdrop><div class="modal"><div class="modal-head"><h3>${title}</h3><button class="close" data-action="close-modal" aria-label="Cerrar">×</button></div>${body}</div></div>`;}
  function closeModal(){$('#modal-root').innerHTML='';}
  function openSession(){return cache.sessions.find(s=>!s.closedAt)||null;}
  function saleTotals(sales){return sales.reduce((a,s)=>a+Number(s.total||0),0);}
  function renderDashboard(){
    const todays=cache.sales.filter(s=>dateKey(s.createdAt)===today());const total=saleTotals(todays);const low=cache.products.filter(p=>!p.archived&&Number(p.stock)<=Number(p.minStock||0));const session=openSession();
    const profit=todays.reduce((a,s)=>a+Number(s.profit||0),0);
    $('#view-dashboard').innerHTML=`<div class="hero"><p class="eyebrow">RESUMEN DE TU NEGOCIO</p><h2>¡Hola, ${esc(currentUser.name.split(' ')[0])}! 👋</h2><p>${esc(currentStore.name)} · ${new Date().toLocaleDateString('es-MX',{weekday:'long',day:'numeric',month:'long'})}</p></div>
      <div class="stats"><div class="stat"><div class="label">Ventas de hoy</div><div class="value">${money(total)}</div><div class="hint">${todays.length} operación(es)</div></div><div class="stat ${currentUser.role==='owner'?'':'hidden'}"><div class="label">Utilidad estimada</div><div class="value">${money(profit)}</div><div class="hint">Antes de gastos</div></div><div class="stat"><div class="label">Productos activos</div><div class="value">${cache.products.filter(p=>!p.archived).length}</div><div class="hint">En tu catálogo</div></div><div class="stat"><div class="label">Por resurtir</div><div class="value" style="color:${low.length?'var(--red)':'var(--green)'}">${low.length}</div><div class="hint">En mínimo o agotados</div></div></div>
      <div class="section-card"><div class="section-title"><h3>Accesos rápidos</h3><small>Lo más usado</small></div><div class="quick-grid"><button class="quick" data-view="sales"><span>🧾</span><strong>Registrar venta</strong><small>Cobrar productos</small></button><button class="quick" data-view="products"><span>📦</span><strong>Inventario</strong><small>Productos y existencias</small></button><button class="quick" data-view="cash"><span>💵</span><strong>Control de caja</strong><small>${session?'Caja abierta':'Abrir turno'}</small></button><button class="quick" data-view="reports"><span>📊</span><strong>Ver reportes</strong><small>Ventas y utilidad</small></button></div></div>
      <div class="section-card"><div class="section-title"><h3>Estado de caja</h3>${session?'<span class="pill">● Abierta</span>':'<span class="pill warning">Cerrada</span>'}</div>${session?`<div class="total-line"><span>Fondo inicial</span><b>${money(session.openingAmount)}</b></div><p class="subtle">Abierta: ${dateTime(session.startedAt)}</p><button class="btn secondary full" data-view="cash">Ir a caja</button>`:`<p class="muted" style="font-size:12px">No hay un turno abierto. Abre caja para comenzar a registrar ventas.</p><button class="btn full" data-action="open-cash">Abrir caja</button>`}</div>
      <div class="section-card"><div class="section-title"><h3>Productos por resurtir</h3><button class="link-btn" data-view="products">Ver inventario</button></div>${low.length?`<div class="list">${low.slice(0,5).map(p=>`<div class="list-row"><span><strong>${esc(p.name)}</strong><small>Existencia: ${p.stock} ${esc(p.unit||'pza')} · Mínimo: ${p.minStock}</small></span><span class="pill danger">Resurtir</span></div>`).join('')}</div>`:`<div class="empty"><b>✅</b>Todo bien. No hay productos debajo del mínimo.</div>`}</div>`;
  }
  function renderSales(){
    const products=cache.products.filter(p=>!p.archived).sort((a,b)=>a.name.localeCompare(b.name));
    const filtered=products.filter(p=>`${p.name} ${p.barcode||''} ${p.category||''}`.toLowerCase().includes(productFilter.toLowerCase()));
    const session=openSession();
    $('#view-sales').innerHTML=`${pageHead('Nueva venta','Busca o toca un producto para agregarlo al carrito')}
      ${!session?`<div class="notice danger-note" style="margin-bottom:12px">La caja está cerrada. <button class="link-btn" data-action="open-cash">Abrir caja ahora</button> para comenzar a vender.</div>`:''}
      <div class="toolbar"><input class="searchbox" id="sale-search" value="${esc(productFilter)}" placeholder="Buscar producto o escanear código…" autocomplete="off"><button class="btn secondary" data-action="clear-cart">Vaciar</button></div>
      <div class="product-grid">${filtered.slice(0,30).map(p=>`<button class="product-card" data-add-product="${esc(p.id)}" ${Number(p.stock)<=0?'disabled':''}><strong>${esc(p.name)}</strong><div class="price">${money(p.price)}</div><small class="${Number(p.stock)<=Number(p.minStock||0)?'stock-low':''}">${Number(p.stock)<=0?'Agotado':`Existencia: ${p.stock} ${esc(p.unit||'pza')}`}</small></button>`).join('')||'<div class="empty" style="grid-column:1/-1">No encontramos productos. Registra uno en Productos.</div>'}</div>
      <div class="section-card" style="margin-top:15px"><div class="section-title"><h3>🛒 Carrito</h3><small>${cart.length} artículo(s)</small></div>${cart.length?`<div class="cart-list">${cart.map(item=>`<div class="cart-item"><div><strong>${esc(item.name)}</strong><small>${money(item.price)} por ${esc(item.unit||'pza')}</small><div class="qty-controls"><button data-cart-change="${esc(item.productId)}" data-delta="-1">−</button><input class="qty-input" data-cart-qty="${esc(item.productId)}" type="number" min="0.001" step="0.001" value="${item.qty}" aria-label="Cantidad"><button data-cart-change="${esc(item.productId)}" data-delta="1">＋</button><button class="link-btn" data-cart-remove="${esc(item.productId)}" style="padding:2px 5px;color:var(--red)">Quitar</button></div></div><div class="line-total">${money(item.price*item.qty)}</div></div>`).join('')}</div><div class="total-line grand"><span>Total</span><span>${money(cart.reduce((a,i)=>a+i.price*i.qty,0))}</span></div><button class="btn full" data-action="checkout" ${!session?'disabled':''}>Cobrar venta</button>`:`<div class="empty"><b>🛒</b>Tu carrito está vacío.<br>Selecciona productos para iniciar una venta.</div>`}</div>`;
  }
  function renderProducts(){
    const active=cache.products.filter(p=>!p.archived).sort((a,b)=>a.name.localeCompare(b.name));
    const search=window.productPageSearch||'';const filtered=active.filter(p=>`${p.name} ${p.barcode||''} ${p.category||''}`.toLowerCase().includes(search.toLowerCase()));
    $('#view-products').innerHTML=`${pageHead('Productos','Administra precios y existencias',currentUser.role==='owner'?'<button class="btn small" data-action="add-product">＋ Agregar</button>':'')}
      <div class="toolbar"><input class="searchbox" id="product-search" value="${esc(search)}" placeholder="Buscar nombre, código o categoría"></div>
      <div class="stats"><div class="stat"><div class="label">Productos</div><div class="value">${active.length}</div></div><div class="stat"><div class="label">Bajo mínimo</div><div class="value" style="color:var(--red)">${active.filter(p=>Number(p.stock)<=Number(p.minStock||0)).length}</div></div></div>
      <div class="section-card"><div class="section-title"><h3>Catálogo e inventario</h3><small>${filtered.length} resultado(s)</small></div>${filtered.length?`<div class="table-wrap"><table class="data-table"><thead><tr><th>Producto</th><th>Existencia</th><th>Precio</th>${currentUser.role==='owner'?'<th>Costo</th>':''}<th></th></tr></thead><tbody>${filtered.map(p=>`<tr><td><strong>${esc(p.name)}</strong><br><span class="subtle">${esc(p.category||'Sin categoría')} ${p.barcode?`· ${esc(p.barcode)}`:''}</span></td><td><span class="${Number(p.stock)<=Number(p.minStock||0)?'pill danger':'pill'}">${p.stock} ${esc(p.unit||'pza')}</span></td><td>${money(p.price)}</td>${currentUser.role==='owner'?`<td>${money(p.cost)}</td>`:''}<td>${currentUser.role==='owner'?`<button class="btn small ghost" data-edit-product="${esc(p.id)}">Editar</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty"><b>📦</b>Aún no hay productos. Agrega los primeros artículos de tu tienda.</div>'}</div>`;
  }
  function sessionTotals(session){
    const sales=cache.sales.filter(s=>s.createdAt>=session.startedAt&&(!session.closedAt||s.createdAt<=session.closedAt));
    const expenses=cache.expenses.filter(e=>e.createdAt>=session.startedAt&&(!session.closedAt||e.createdAt<=session.closedAt));
    const cashSales=sales.filter(s=>s.paymentMethod==='Efectivo').reduce((a,s)=>a+s.total,0);
    const cardSales=sales.filter(s=>s.paymentMethod==='Tarjeta').reduce((a,s)=>a+s.total,0);
    const transferSales=sales.filter(s=>s.paymentMethod==='Transferencia').reduce((a,s)=>a+s.total,0);
    const cashExpenses=expenses.filter(e=>e.paymentMethod==='Efectivo').reduce((a,e)=>a+e.amount,0);
    return {sales,expenses,cashSales,cardSales,transferSales,cashExpenses,expected:Number(session.openingAmount)+cashSales-cashExpenses};
  }
  function renderCash(){
    const session=openSession();const isOwner=currentUser.role==='owner';
    if(!session){$('#view-cash').innerHTML=`${pageHead('Caja','Apertura y cierre de turno')}<div class="section-card"><div class="empty"><b>💵</b>No hay una caja abierta.</div><button class="btn full" data-action="open-cash">Abrir caja</button></div>${renderRecentSessions()}`;return;}
    const t=sessionTotals(session);
    $('#view-cash').innerHTML=`${pageHead('Caja abierta','Control de efectivo y formas de pago')}<div class="hero"><p class="eyebrow">EFECTIVO ESPERADO EN CAJA</p><h2>${money(t.expected)}</h2><p>Fondo inicial ${money(session.openingAmount)} · Abierta ${dateTime(session.startedAt)}</p></div>
      <div class="stats"><div class="stat"><div class="label">Ventas en efectivo</div><div class="value">${money(t.cashSales)}</div></div><div class="stat"><div class="label">Tarjeta</div><div class="value">${money(t.cardSales)}</div></div><div class="stat"><div class="label">Transferencias</div><div class="value">${money(t.transferSales)}</div></div><div class="stat"><div class="label">Gastos en efectivo</div><div class="value">${money(t.cashExpenses)}</div></div></div>
      <div class="section-card"><div class="section-title"><h3>Movimientos del turno</h3><span class="pill">${t.sales.length} venta(s)</span></div><div class="total-line"><span>Fondo inicial</span><b>${money(session.openingAmount)}</b></div><div class="total-line"><span>+ Ventas en efectivo</span><b>${money(t.cashSales)}</b></div><div class="total-line"><span>− Gastos pagados en efectivo</span><b>${money(t.cashExpenses)}</b></div><div class="total-line grand"><span>Efectivo esperado</span><span>${money(t.expected)}</span></div><div class="inline-actions">${isOwner?'<button class="btn secondary" data-action="add-expense">＋ Registrar gasto</button>':''}<button class="btn dark" data-action="close-cash">Cerrar turno</button></div></div>
      <div class="section-card"><div class="section-title"><h3>Ventas de este turno</h3><small>${t.sales.length} movimiento(s)</small></div>${t.sales.length?`<div class="list">${t.sales.slice().sort((a,b)=>b.createdAt-a.createdAt).slice(0,8).map(s=>`<div class="list-row"><span><strong>${esc(s.ticket)}</strong><small>${dateTime(s.createdAt)} · ${esc(s.paymentMethod)}</small></span><span class="amount">${money(s.total)}</span></div>`).join('')}</div>`:'<div class="empty">Aún no hay ventas en este turno.</div>'}</div>`;
  }
  function renderRecentSessions(){const closed=cache.sessions.filter(s=>s.closedAt).sort((a,b)=>b.closedAt-a.closedAt).slice(0,5);return `<div class="section-card"><div class="section-title"><h3>Últimos cortes</h3></div>${closed.length?`<div class="list">${closed.map(s=>`<div class="list-row"><span><strong>${dateTime(s.closedAt)}</strong><small>Esperado ${money(s.expectedCash)} · Contado ${money(s.countedCash)}</small></span><span class="pill ${Math.abs(s.difference)<0.01?'':'warning'}">${money(s.difference)}</span></div>`).join('')}</div>`:'<div class="empty">Todavía no hay cortes de caja.</div>'}</div>`;}
  function renderReports(){
    const sales=cache.sales.filter(s=>reportFilter==='today'?dateKey(s.createdAt)===today():reportFilter==='week'?s.createdAt>=Date.now()-7*86400000:true);
    const expenses=cache.expenses.filter(e=>reportFilter==='today'?dateKey(e.createdAt)===today():reportFilter==='week'?e.createdAt>=Date.now()-7*86400000:true);
    const total=saleTotals(sales),cost=sales.reduce((a,s)=>a+Number(s.costTotal||0),0),gross=total-cost,expenseTotal=expenses.reduce((a,e)=>a+e.amount,0);
    const byProduct={};sales.forEach(s=>s.items.forEach(i=>{const k=i.name;byProduct[k]=(byProduct[k]||0)+i.qty;}));const top=Object.entries(byProduct).sort((a,b)=>b[1]-a[1]).slice(0,5);const max=top[0]?.[1]||1;
    $('#view-reports').innerHTML=`${pageHead('Reportes','Conoce cómo marcha tu negocio')}<div class="tabs"><button class="tab ${reportFilter==='today'?'active':''}" data-report="today">Hoy</button><button class="tab ${reportFilter==='week'?'active':''}" data-report="week">7 días</button><button class="tab ${reportFilter==='all'?'active':''}" data-report="all">Todo</button></div>
      <div class="stats"><div class="stat"><div class="label">Ventas</div><div class="value">${money(total)}</div><div class="hint">${sales.length} tickets</div></div><div class="stat"><div class="label">Costo de productos</div><div class="value">${money(cost)}</div></div><div class="stat"><div class="label">Utilidad bruta</div><div class="value">${money(gross)}</div></div><div class="stat"><div class="label">Gastos registrados</div><div class="value">${money(expenseTotal)}</div><div class="hint">Utilidad estimada: ${money(gross-expenseTotal)}</div></div></div>
      <div class="section-card"><div class="section-title"><h3>Productos más vendidos</h3><small>Por cantidad</small></div>${top.length?top.map(([name,qty])=>`<div class="bar-row"><div class="bar-meta"><strong>${esc(name)}</strong><span>${qty} pza(s)</span></div><div class="bar-track"><div class="bar-fill" style="width:${Math.max(5,qty/max*100)}%"></div></div></div>`).join(''):'<div class="empty">Aún no hay ventas para este periodo.</div>'}</div>
      <div class="section-card"><div class="section-title"><h3>Ventas recientes</h3><small>${sales.length} en periodo</small></div>${sales.length?`<div class="list">${sales.slice().sort((a,b)=>b.createdAt-a.createdAt).slice(0,12).map(s=>`<div class="list-row"><span><strong>${esc(s.ticket)}</strong><small>${dateTime(s.createdAt)} · ${esc(s.paymentMethod)}</small></span><span class="amount">${money(s.total)}</span></div>`).join('')}</div>`:'<div class="empty">Sin ventas registradas.</div>'}</div>`;
  }
  function renderSettings(){
    const users=cache.users;
    $('#view-settings').innerHTML=`${pageHead('Ajustes','Configuración del negocio y respaldos')}<div class="section-card"><div class="section-title"><h3>Mi negocio</h3><span class="pill">Activo</span></div><div class="field"><label>Nombre del negocio</label><input id="store-name" value="${esc(currentStore.name)}" maxlength="70"></div><button class="btn secondary full" data-action="save-store-name">Guardar nombre</button></div>
      <div class="section-card"><div class="section-title"><h3>Usuarios y permisos</h3><button class="btn small" data-action="add-user">＋ Empleado</button></div><p class="subtle">El propietario administra el catálogo, caja y reportes. El empleado puede registrar ventas y consultar existencias.</p><div class="list">${users.map(u=>`<div class="list-row"><span><strong>${esc(u.name)} ${u.id===currentUser.id?'(tú)':''}</strong><small>${u.role==='owner'?'Propietario':'Empleado'} · ${u.active===false?'Inactivo':'Activo'}</small></span>${u.role==='cashier'?`<button class="btn small ghost" data-toggle-user="${esc(u.id)}">${u.active===false?'Activar':'Desactivar'}</button>`:''}</div>`).join('')}</div></div>
      <div class="section-card"><div class="section-title"><h3>Respaldo de datos</h3></div><p class="muted" style="font-size:12px">Descarga un archivo con tus productos, ventas, inventario, gastos y cortes. Guárdalo en un lugar seguro.</p><button class="btn secondary full" data-action="backup">⬇ Descargar respaldo</button><div class="field"><label>Restaurar respaldo JSON</label><input type="file" id="restore-file" accept="application/json,.json"></div><button class="btn ghost full" data-action="restore">Restaurar archivo seleccionado</button></div>
      <div class="section-card"><div class="section-title"><h3>Instalar en Android</h3></div><div class="notice">Usa el menú de Chrome y selecciona <b>“Instalar aplicación”</b> o <b>“Agregar a pantalla principal”</b>. Una vez instalada, MI TIENDITA 360 puede abrirse como una app y trabajar sin internet.</div><button class="btn secondary full" style="margin-top:10px" data-action="install">Instalar aplicación</button></div>
      <div class="section-card"><div class="section-title"><h3>Sesión y negocio</h3></div><button class="btn ghost full" data-action="switch-store">Cambiar de negocio</button><button class="btn danger full" style="margin-top:8px" data-action="logout">Cerrar sesión</button></div>
      <div class="notice danger-note">Importante: esta versión guarda la información en el almacenamiento del navegador de este teléfono. No borres los datos de Chrome sin antes descargar un respaldo. La sincronización entre teléfonos y el servidor Supabase aún no está activada en este prototipo.</div>`;
  }

  function addProductToCart(id){const p=cache.products.find(x=>x.id===id&&!x.archived);if(!p)return;if(Number(p.stock)<=0){toast('Producto agotado');return;}const item=cart.find(x=>x.productId===id);if(item){if(item.qty+1>Number(p.stock)){toast('No hay suficiente existencia');return;}item.qty++;}else cart.push({productId:p.id,name:p.name,price:Number(p.price),cost:Number(p.cost),unit:p.unit||'pza',qty:1});renderSales();}
  function changeCart(id,delta){const item=cart.find(x=>x.productId===id);if(!item)return;const p=cache.products.find(x=>x.id===id);item.qty+=delta;if(item.qty<=0)cart=cart.filter(x=>x.productId!==id);else if(item.qty>Number(p?.stock||0)){item.qty=Number(p.stock);toast('No hay suficiente existencia');}renderSales();}
  function openProductModal(id=null){if(currentUser.role!=='owner')return;const p=id?cache.products.find(x=>x.id===id):null;
    openModal(p?'Editar producto':'Agregar producto',`<form id="product-form"><input type="hidden" name="id" value="${esc(p?.id||'')}"><div class="form-grid"><div class="field wide"><label>Nombre del producto *</label><input name="name" value="${esc(p?.name||'')}" required maxlength="100" placeholder="Ej. Leche entera 1 litro"></div><div class="field"><label>Categoría</label><input name="category" value="${esc(p?.category||'')}" placeholder="Abarrotes"></div><div class="field"><label>Código de barras</label><input name="barcode" value="${esc(p?.barcode||'')}" placeholder="Opcional"></div><div class="field"><label>Precio de venta ($) *</label><input name="price" type="number" min="0.01" step="0.01" value="${esc(p?.price??'')}" required></div><div class="field"><label>Costo ($)</label><input name="cost" type="number" min="0" step="0.01" value="${esc(p?.cost??'0')}"></div><div class="field"><label>Existencia *</label><input name="stock" type="number" min="0" step="0.001" value="${esc(p?.stock??'0')}" required></div><div class="field"><label>Unidad</label><select name="unit">${['pza','paquete','caja','kg','g','litro','ml','bolsa'].map(u=>`<option ${p?.unit===u?'selected':''}>${u}</option>`).join('')}</select></div><div class="field"><label>Existencia mínima</label><input name="minStock" type="number" min="0" step="0.001" value="${esc(p?.minStock??'0')}"></div></div><div class="modal-actions"><button class="btn" type="submit">Guardar producto</button>${p?'<button class="btn danger" type="button" data-action="archive-product">Desactivar</button>':''}</div></form>`);
  }
  function openOpenCash(){if(openSession()){toast('Ya hay una caja abierta');return;}openModal('Abrir caja',`<form id="open-cash-form"><p class="muted" style="font-size:12px">Registra cuánto efectivo tienes al iniciar el turno.</p><div class="field"><label>Fondo inicial en efectivo ($)</label><input name="opening" type="number" min="0" step="0.01" value="0" required></div><button class="btn full" type="submit">Abrir caja</button></form>`);}
  function openCloseCash(){const s=openSession();if(!s)return;const t=sessionTotals(s);openModal('Cerrar turno',`<form id="close-cash-form"><div class="notice">El sistema calcula ${money(t.expected)} en efectivo. Cuenta el dinero físico e ingresa el total real.</div><div class="total-line"><span>Efectivo esperado</span><b>${money(t.expected)}</b></div><div class="field"><label>Efectivo contado ($)</label><input name="counted" type="number" min="0" step="0.01" value="${t.expected.toFixed(2)}" required></div><div class="field"><label>Nota (opcional)</label><input name="note" maxlength="120" placeholder="Ej. Faltaron $20"></div><button class="btn full" type="submit">Confirmar corte de caja</button></form>`);}
  function openExpense(){if(currentUser.role!=='owner'){toast('Solo el propietario puede registrar gastos');return;}openModal('Registrar gasto',`<form id="expense-form"><div class="form-grid"><div class="field wide"><label>Concepto *</label><input name="description" required maxlength="90" placeholder="Ej. Pago de bolsas"></div><div class="field"><label>Monto ($) *</label><input name="amount" type="number" min="0.01" step="0.01" required></div><div class="field"><label>Forma de pago</label><select name="paymentMethod"><option>Efectivo</option><option>Tarjeta</option><option>Transferencia</option></select></div><div class="field wide"><label>Categoría</label><select name="category"><option>Mercancía</option><option>Servicios</option><option>Transporte</option><option>Insumos</option><option>Otros</option></select></div></div><button class="btn full" type="submit">Guardar gasto</button></form>`);}
  function openCheckout(){if(!openSession()){toast('Primero abre la caja');return;}if(!cart.length)return;const total=cart.reduce((a,i)=>a+i.price*i.qty,0);openModal('Cobrar venta',`<form id="checkout-form"><div class="hero" style="margin:0 0 12px"><p class="eyebrow">TOTAL A COBRAR</p><h2>${money(total)}</h2></div><div class="field"><label>Forma de pago</label><select name="method" id="payment-method"><option>Efectivo</option><option>Tarjeta</option><option>Transferencia</option></select></div><div class="field" id="cash-received-field"><label>¿Con cuánto paga? ($)</label><input name="received" id="cash-received" type="number" min="${total.toFixed(2)}" step="0.01" value="${total.toFixed(2)}" required></div><div class="total-line"><span>Cambio</span><b id="change-display">${money(0)}</b></div><button class="btn full" type="submit">Confirmar y guardar venta</button></form>`);}
  function openUserModal(){if(currentUser.role!=='owner')return;openModal('Agregar empleado',`<form id="user-form"><div class="field"><label>Nombre del empleado</label><input name="name" required maxlength="60"></div><div class="field"><label>PIN de acceso (4 a 8 números)</label><input name="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" minlength="4" maxlength="8" required></div><div class="field"><label>Confirma el PIN</label><input name="pin2" type="password" inputmode="numeric" pattern="[0-9]{4,8}" minlength="4" maxlength="8" required></div><div class="notice">El empleado podrá registrar ventas y consultar productos, pero no cambiar precios ni ver los ajustes del negocio.</div><button class="btn full" type="submit">Crear empleado</button></form>`);}
  async function createSale(){
    const s=openSession();if(!s)throw new Error('Abre la caja antes de vender');if(!cart.length)throw new Error('El carrito está vacío');
    const total=cart.reduce((a,i)=>a+i.price*i.qty,0);const costTotal=cart.reduce((a,i)=>a+i.cost*i.qty,0);
    for(const i of cart){const p=cache.products.find(x=>x.id===i.productId);if(!p||Number(p.stock)<i.qty)throw new Error(`Existencia insuficiente para ${i.name}`);}
    const now=Date.now(),id=uid(),ticket=`V-${now.toString(36).toUpperCase()}-${Math.random().toString(36).slice(2,5).toUpperCase()}`;const method=$('#checkout-form').elements.method.value;const received=method==='Efectivo'?Number($('#checkout-form').elements.received.value):total;
    if(method==='Efectivo'&&received<total)throw new Error('El efectivo recibido no cubre el total');
    const sale={id,storeId:currentStore.id,ticket,createdAt:now,userId:currentUser.id,userName:currentUser.name,paymentMethod:method,total,costTotal,profit:total-costTotal,received:method==='Efectivo'?received:null,change:method==='Efectivo'?received-total:0,items:cart.map(i=>({...i}))};
    const tx=db.transaction(['sales','products','movements'],'readwrite');const ps=tx.objectStore('products'),ss=tx.objectStore('sales'),ms=tx.objectStore('movements');ss.add(sale);
    cart.forEach(i=>{const p=cache.products.find(x=>x.id===i.productId);const updated={...p,stock:Number(p.stock)-i.qty,updatedAt:now};ps.put(updated);ms.add({id:uid(),storeId:currentStore.id,productId:p.id,productName:p.name,type:'sale',quantity:-i.qty,createdAt:now,referenceId:id,notes:ticket,userId:currentUser.id});});
    await txDone(tx);cart=[];closeModal();await refresh();toast(`Venta guardada. Cambio: ${money(sale.change)}`);setView('sales');
  }
  async function exportBackup(){const data={app:'MI TIENDITA 360',version:1,exportedAt:new Date().toISOString(),store:currentStore};for(const t of TABLES.filter(x=>!['stores','users'].includes(x)))data[t]=(await listForStore(t));const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=`respaldo-mi-tiendita-${today()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('Respaldo descargado');}
  async function restoreBackup(){const file=$('#restore-file')?.files?.[0];if(!file){toast('Selecciona primero un archivo JSON');return;}try{const parsed=JSON.parse(await file.text());if(parsed.app!=='MI TIENDITA 360'||!parsed.store||!parsed.products)throw new Error('El archivo no parece un respaldo válido');if(!confirm('Esto agregará los registros del respaldo a esta tiendita. ¿Continuar?'))return;
    const names=TABLES.filter(x=>x!=='stores');const tx=db.transaction(names,'readwrite');names.forEach(t=>(parsed[t]||[]).forEach(row=>{if(row.storeId===parsed.store.id){const copy={...row,storeId:currentStore.id};tx.objectStore(t).put(copy);}}));await txDone(tx);await refresh();toast('Respaldo restaurado');}catch(e){toast(`No se pudo restaurar: ${e.message}`);}}

  // Eventos generales: los botones se gestionan por delegación para mantener la interfaz ligera.
  document.addEventListener('click',async e=>{
    const gate=e.target.closest('[data-gate]');if(gate){const a=gate.dataset.gate;if(a==='back'){pendingStoreId=null;renderGate();}if(a==='new-store')renderCreateStore();return;}
    const storeBtn=e.target.closest('[data-store]');if(storeBtn){pendingStoreId=storeBtn.dataset.store;renderGate();return;}
    const nav=e.target.closest('[data-view]');if(nav){setView(nav.dataset.view);return;}
    const add=e.target.closest('[data-add-product]');if(add){addProductToCart(add.dataset.addProduct);return;}
    const change=e.target.closest('[data-cart-change]');if(change){changeCart(change.dataset.cartChange,Number(change.dataset.delta));return;}
    const removeItem=e.target.closest('[data-cart-remove]');if(removeItem){cart=cart.filter(x=>x.productId!==removeItem.dataset.cartRemove);renderSales();return;}
    const edit=e.target.closest('[data-edit-product]');if(edit){openProductModal(edit.dataset.editProduct);return;}
    const toggle=e.target.closest('[data-toggle-user]');if(toggle){const u=cache.users.find(x=>x.id===toggle.dataset.toggleUser);if(u){u.active=u.active===false;await put('users',u);await refresh();toast(u.active?'Empleado activado':'Empleado desactivado');}return;}
    const report=e.target.closest('[data-report]');if(report){reportFilter=report.dataset.report;renderReports();return;}
    const act=e.target.closest('[data-action]');if(act){const a=act.dataset.action;
      if(a==='close-modal'){closeModal();return;}if(a==='add-product'){openProductModal();return;}if(a==='open-cash'){openOpenCash();return;}if(a==='close-cash'){openCloseCash();return;}if(a==='add-expense'){openExpense();return;}if(a==='checkout'){openCheckout();return;}if(a==='clear-cart'){cart=[];renderSales();return;}if(a==='add-user'){openUserModal();return;}if(a==='archive-product'){const id=$('#product-form').elements.id.value;const p=cache.products.find(x=>x.id===id);if(p&&confirm(`¿Desactivar ${p.name}? No se borrará su historial.`)){p.archived=true;await put('products',p);closeModal();await refresh();toast('Producto desactivado');}return;}
      if(a==='save-store-name'){const v=$('#store-name').value.trim();if(!v){toast('Escribe el nombre del negocio');return;}currentStore.name=v;await put('stores',currentStore);$('#store-label').textContent=v;toast('Nombre actualizado');return;}
      if(a==='backup'){if(currentUser.role!=='owner'){toast('Solo el propietario puede crear respaldos');return;}await exportBackup();return;}if(a==='restore'){await restoreBackup();return;}if(a==='switch-store'||a==='logout'){currentStore=null;currentUser=null;pendingStoreId=null;cart=[];setGate('');renderGate();return;}if(a==='install'){installApp();return;}
    }
    if(e.target.matches('[data-close-backdrop]'))closeModal();
  });
  document.addEventListener('input',e=>{
    if(e.target.id==='sale-search'){productFilter=e.target.value;const pos=e.target.selectionStart;renderSales();const el=$('#sale-search');el.focus();el.setSelectionRange(pos,pos);}
    if(e.target.id==='product-search'){window.productPageSearch=e.target.value;const pos=e.target.selectionStart;renderProducts();const el=$('#product-search');el.focus();el.setSelectionRange(pos,pos);}
    if(e.target.id==='cash-received'){const total=cart.reduce((a,i)=>a+i.price*i.qty,0);$('#change-display').textContent=money(Math.max(0,Number(e.target.value)-total));}
  });
  document.addEventListener('change',e=>{if(e.target.id==='payment-method'){const cash=e.target.value==='Efectivo';$('#cash-received-field').classList.toggle('hidden',!cash);}if(e.target.matches('[data-cart-qty]')){const id=e.target.dataset.cartQty;const item=cart.find(x=>x.productId===id);const p=cache.products.find(x=>x.id===id);const qty=Number(e.target.value);if(!item||!p)return;if(!(qty>0)){cart=cart.filter(x=>x.productId!==id);}else if(qty>Number(p.stock)){item.qty=Number(p.stock);toast('La cantidad supera la existencia disponible');}else{item.qty=qty;}renderSales();}});
  document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.id==='sale-search'){e.preventDefault();const q=e.target.value.trim().toLowerCase();const match=cache.products.find(p=>!p.archived&&String(p.barcode||'').toLowerCase()===q)||cache.products.find(p=>!p.archived&&p.name.toLowerCase().includes(q));if(match){addProductToCart(match.id);productFilter='';renderSales();}}});
  document.addEventListener('submit',async e=>{
    e.preventDefault();const form=e.target;const fd=new FormData(form);
    try{
      if(form.id==='create-store-form'){
        const storeName=String(fd.get('storeName')).trim(),ownerName=String(fd.get('ownerName')).trim(),pin=String(fd.get('pin')),pin2=String(fd.get('pin2'));if(pin!==pin2)throw new Error('Los PIN no coinciden');if(!/^\d{4,8}$/.test(pin))throw new Error('El PIN debe tener entre 4 y 8 números');
        const store={id:uid(),name:storeName,createdAt:Date.now(),currency:'MXN'};const creds=await hashPin(pin);const owner={id:uid(),storeId:store.id,name:ownerName,role:'owner',pinSalt:creds.salt,pinHash:creds.hash,active:true,createdAt:Date.now()};
        const tx=db.transaction(['stores','users'],'readwrite');tx.objectStore('stores').add(store);tx.objectStore('users').add(owner);await txDone(tx);pendingStoreId=store.id;toast('Negocio creado. Inicia sesión.');renderGate();return;
      }
      if(form.id==='login-form'){
        const user=await get('users',String(fd.get('userId')));if(!user||user.active===false)throw new Error('Usuario no disponible');if(!(await verifyPin(String(fd.get('pin')),user)))throw new Error('PIN incorrecto');currentStore=await get('stores',user.storeId);currentUser=user;await refresh();showApp();return;
      }
      if(form.id==='product-form'){
        if(currentUser.role!=='owner')throw new Error('Solo el propietario puede modificar productos');const id=String(fd.get('id')||'');const old=id?cache.products.find(p=>p.id===id):null;const p={id:id||uid(),storeId:currentStore.id,name:String(fd.get('name')).trim(),category:String(fd.get('category')).trim(),barcode:String(fd.get('barcode')).trim(),price:Number(fd.get('price')),cost:Number(fd.get('cost')||0),stock:Number(fd.get('stock')),unit:String(fd.get('unit')),minStock:Number(fd.get('minStock')||0),archived:false,createdAt:old?.createdAt||Date.now(),updatedAt:Date.now()};if(!(p.price>0)||p.stock<0||p.cost<0||p.minStock<0)throw new Error('Revisa los precios y las existencias');await put('products',p);if(old&&old.stock!==p.stock){await put('movements',{id:uid(),storeId:currentStore.id,productId:p.id,productName:p.name,type:'adjustment',quantity:p.stock-old.stock,createdAt:Date.now(),notes:'Ajuste desde edición',userId:currentUser.id});}closeModal();await refresh();toast('Producto guardado');return;
      }
      if(form.id==='open-cash-form'){
        if(openSession())throw new Error('Ya existe una caja abierta');const session={id:uid(),storeId:currentStore.id,startedAt:Date.now(),openingAmount:Number(fd.get('opening')||0),openedBy:currentUser.id,openedByName:currentUser.name,closedAt:null};if(session.openingAmount<0)throw new Error('El fondo no puede ser negativo');await put('cash_sessions',session);closeModal();await refresh();toast('Caja abierta');return;
      }
      if(form.id==='expense-form'){
        const amount=Number(fd.get('amount'));if(!(amount>0))throw new Error('El monto debe ser mayor que cero');const expense={id:uid(),storeId:currentStore.id,description:String(fd.get('description')).trim(),amount,category:String(fd.get('category')),paymentMethod:String(fd.get('paymentMethod')),createdAt:Date.now(),userId:currentUser.id};await put('expenses',expense);closeModal();await refresh();toast('Gasto registrado');return;
      }
      if(form.id==='close-cash-form'){
        const s=openSession();if(!s)throw new Error('No hay una caja abierta');const counted=Number(fd.get('counted'));if(counted<0)throw new Error('El efectivo contado no puede ser negativo');const totals=sessionTotals(s);s.closedAt=Date.now();s.countedCash=counted;s.expectedCash=totals.expected;s.difference=counted-totals.expected;s.note=String(fd.get('note')||'');s.closedBy=currentUser.id;s.closedByName=currentUser.name;await put('cash_sessions',s);closeModal();await refresh();toast(`Corte guardado. Diferencia: ${money(s.difference)}`);return;
      }
      if(form.id==='checkout-form'){await createSale();return;}
      if(form.id==='user-form'){
        if(String(fd.get('pin'))!==String(fd.get('pin2')))throw new Error('Los PIN no coinciden');const pin=String(fd.get('pin'));if(!/^\d{4,8}$/.test(pin))throw new Error('El PIN debe tener entre 4 y 8 números');const creds=await hashPin(pin);const user={id:uid(),storeId:currentStore.id,name:String(fd.get('name')).trim(),role:'cashier',pinSalt:creds.salt,pinHash:creds.hash,active:true,createdAt:Date.now()};await put('users',user);closeModal();await refresh();toast('Empleado agregado');return;
      }
    }catch(err){toast(err?.message||'Ocurrió un error');}
  });
  async function installApp(){if(deferredInstall){deferredInstall.prompt();const result=await deferredInstall.userChoice;deferredInstall=null;if(result?.outcome==='accepted')toast('Instalación iniciada');}else{toast('En Chrome: menú ⋮ → Instalar aplicación o Agregar a pantalla principal');}}
  window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();deferredInstall=e;});
  window.addEventListener('appinstalled',()=>toast('MI TIENDITA 360 quedó instalada'));
  window.addEventListener('online',()=>{$('#connection').innerHTML='<i></i> En línea';});window.addEventListener('offline',()=>{$('#connection').innerHTML='<i></i> Modo sin conexión';});
  $('#user-menu').addEventListener('click',()=>{openModal('Sesión actual',`<p><b>${esc(currentUser.name)}</b><br><span class="muted" style="font-size:12px">${currentUser.role==='owner'?'Propietario':'Empleado'}</span></p><button class="btn ghost full" data-action="switch-store">Cambiar de negocio</button><button class="btn danger full" style="margin-top:8px" data-action="logout">Cerrar sesión</button>`);});
  async function init(){
    try{db=await openDB();$('#connection').innerHTML=navigator.onLine?'<i></i> En línea':'<i></i> Modo sin conexión';if('serviceWorker' in navigator && location.protocol!=='file:'){navigator.serviceWorker.register('./sw.js').catch(()=>{});}renderGate();
    }catch(e){setGate(`<h3>No se pudo iniciar la aplicación</h3><p class="muted">Tu navegador no permite la base de datos local. Abre esta app desde Chrome actualizado y con conexión HTTPS.</p><p class="tiny">${esc(e.message)}</p>`);}
  }
  init();
})();
