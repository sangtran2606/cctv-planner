// CCTV Planner - single-file vanilla JS app
// Runs in browser (PC/Android). Uses PDF.js, Konva, jsPDF (CDN).

(function () {
  'use strict';

  // -------------------- State --------------------
  const state = {
    projectName: '',
    pdfDoc: null,
    pdfData: null, // ArrayBuffer for save/export
    pageNum: 1,
    pageCount: 0,
    pageViewport: null, // {width,height} at scale 1
    zoom: 1,
    tool: 'select',
    // per-page data
    pages: {}, // pageNum -> { devices:[], hubs:[], routes:[], scalePxPerM, name, floorLevel, floorHeightM }
    settings: {
      slackPercent: 10,
      extraPerDrop: 2,   // m per drop - termination/connection slack at hub/device
      defaultRise: 3,    // m - default device mounting height (vertical run inside floor)
      floorHeightM: 3.5,
      scalePxPerM: null, // global scale applied to all pages (same house)
    },
    // drawing temp
    scalePoints: [],
    cableDraft: null, // {deviceId, devicePage, points:[]}
    selected: null, // {type, id, pageNum}
    // view
    isPanning: false,
    panStart: null,
  };

    function getPageData(num = state.pageNum) {
    const k = String(num);
    if (!state.pages[k]) {
      state.pages[k] = { devices: [], hubs: [], routes: [], scalePxPerM: null, name: 'Trang ' + k, floorLevel: Number(k) || 1, floorHeightM: 3.5 };
    }
    // migrate old fields
    const pd = state.pages[k];
    if (!pd.name) pd.name = 'Trang ' + k;
    if (pd.floorLevel === undefined || pd.floorLevel === null || pd.floorLevel === '') pd.floorLevel = Number(k) || 1;
    if (pd.floorHeightM === undefined || pd.floorHeightM === null || pd.floorHeightM === '') pd.floorHeightM = 3.5;
    return pd;
  }

  function uid(prefix) { return prefix + '_' + Math.random().toString(36).slice(2, 9); }

  // -------------------- DOM --------------------
  const $ = (id) => document.getElementById(id);
  const pdfInput = $('pdfInput');
  const projectInput = $('projectInput');
  const btnSaveProject = $('btnSaveProject');
  const btnExportPdf = $('btnExportPdf');
  const btnExportPng = $('btnExportPng');
  const btnCheckUpdate = $('btnCheckUpdate');
  const updateBanner = $('updateBanner');
  const btnApplyUpdate = $('btnApplyUpdate');
  const prevPage = $('prevPage');
  const nextPage = $('nextPage');
  const pageInfo = $('pageInfo');
  const zoomIn = $('zoomIn');
  const zoomOut = $('zoomOut');
  const zoomFit = $('zoomFit');
  const zoomInfo = $('zoomInfo');
  const projectName = $('projectName');
  const pageNameInput = $('pageName');
  const floorLevelInput = $('floorLevel');
  const floorHeightMInput = $('floorHeightM');
  const scalePxPerMInput = $('scalePxPerM');
  const slackPercentInput = $('slackPercent');
  const extraPerDropInput = $('extraPerDrop');
  const defaultRiseInput = $('defaultRise');
  const selectionProps = $('selectionProps');
  const cableDraftBox = $('cableDraftBox');
  const btnDeleteSelected = $('btnDeleteSelected');
  const btnDuplicateSelected = $('btnDuplicateSelected');
  const btnFinishCableToHub = $('btnFinishCableToHub');
  const btnCancelCable = $('btnCancelCable');
  const statusText = $('statusText');
  const cursorPos = $('cursorPos');
  const routesTableBody = $('routesTableBody');
  const cableSummaryBody = $('cableSummaryBody');
  const devicesTableBody = $('devicesTableBody');
  const calcWarning = $('calcWarning');
  const emptyState = $('emptyState');
  const canvasContainer = $('canvasContainer');
  const stageMount = $('stageMount');
  const toolHint = $('toolHint');
  const pageNavRow = $('pageNavRow');
  const zoomRow = $('zoomRow');
  const pageSectionTitle = $('pageSectionTitle');
  const mobileToolbar = $('mobileToolbar');
  const mobileCanvasControls = $('mobileCanvasControls');
  const mFinishCable = $('mFinishCable');
  const mCancelCable = $('mCancelCable');
  const mConfirmScale = $('mConfirmScale');
  const mCamRotControls = $('mCameraRotControls');
  const mCamRotMinus = $('mCamRotMinus');
  const mCamRotPlus = $('mCamRotPlus');
  const mCamRotAngle = $('mCamRotAngle');
  const holdIndicator = $('holdIndicator');
  const apkVersionEl = $('apkVersion');

  // On phones every canvas action needs an intentional press-and-hold. Short
  // taps stay free for zoom/pan/tool buttons and never place anything.
  const HOLD_MS = 1000;
  const HOLD_MOVE_TOL = 12;

  const toolHints = {
    select: 'PC: click đối tượng để sửa/xóa. ĐT: giữ 1s vào đối tượng để chọn; kéo để di chuyển.',
    pan: 'Kéo 1 ngón (hoặc chuột) để di chuyển bản vẽ. Chụp 2 ngón / chạm đúp để zoom.',
    scale: 'PC: click 2 đầu kích thước. ĐT: giữ 1s ở đầu thứ 1, giữ 1s ở đầu thứ 2 → kéo 2 mũi tên xanh cho khớp → bấm "✓ Nhập số mét".',
    camera: 'PC: click để đặt camera. ĐT: giữ 1s để đặt camera.',
    wifi: 'PC: click để đặt WiFi/AP. ĐT: giữ 1s để đặt WiFi/AP.',
    device: 'PC: click để đặt thiết bị khác. ĐT: giữ 1s để đặt thiết bị khác.',
    hub: 'PC: click để đặt trung tâm. ĐT: giữ 1s để đặt trung tâm.',
    cable: 'PC: click thiết bị → click điểm gãy → click hub. ĐT: giữ 1s thiết bị → chạm nhanh để thêm điểm gãy → chạm nhanh vào hub (hoặc giữ 1s hub).'
  };
  function actionWord() { return isMobileLayout() ? 'Giữ 1s' : 'Click'; }

  // -------------------- Konva setup --------------------
  const stage = new Konva.Stage({
    container: 'stageMount',
    width: 800,
    height: 600,
  });
  const pdfLayer = new Konva.Layer();      // PDF image
  const routeLayer = new Konva.Layer();     // cables
  const markerLayer = new Konva.Layer();   // devices/hubs
  const uiLayer = new Konva.Layer();        // temp drawings
  stage.add(pdfLayer);
  stage.add(routeLayer);
  stage.add(markerLayer);
  stage.add(uiLayer);

  let pdfImageNode = null;

  // -------------------- Utilities --------------------
  function setStatus(msg) { statusText.textContent = msg; }
  function fmt(n, d=2) { return Number.isFinite(n) ? n.toFixed(d) : '-'; }
  function getPointerPos() {
    const pos = stage.getPointerPosition();
    if (!pos) return null;
    // convert from screen pixels to base drawing coordinates (zoom-safe)
    const scale = stage.scaleX() || 1;
    return { x: (pos.x - stage.x()) / scale, y: (pos.y - stage.y()) / scale };
  }
  function dist(a,b){ const dx=a.x-b.x, dy=a.y-b.y; return Math.sqrt(dx*dx+dy*dy); }
  function polylineLength(points){
    let len=0; for(let i=1;i<points.length;i++){ len+=dist({x:points[i-1][0],y:points[i-1][1]},{x:points[i][0],y:points[i][1]}); } return len;
  }
  function escapeHtml(s){ return String(s).replace(/[&<>"]/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c])); }

  function showModal(title, bodyHtml, okText='OK') {
    return new Promise((resolve) => {
      $('modalTitle').textContent = title;
      $('modalBody').innerHTML = bodyHtml;
      $('modalOk').textContent = okText;
      const modal = $('modal');
      modal.style.display = 'flex';
      const cleanup = (val) => { modal.style.display='none'; $('modalOk').onclick=null; $('modalCancel').onclick=null; resolve(val); };
      $('modalCancel').onclick = () => cleanup(null);
      $('modalOk').onclick = () => {
        const inputs = $('modalBody').querySelectorAll('input,select,textarea');
        if (inputs.length === 1) { cleanup(inputs[0].value); return; }
        const data = {};
        inputs.forEach(inp => { data[inp.name || inp.id] = inp.value; });
        cleanup(data);
      };
      const first = $('modalBody').querySelector('input,select,textarea');
      if (first) first.focus();
    });
  }
  function alertModal(title, msg){
    return showModal(title, `<div style="font-size:13px;line-height:1.5;color:#445;">${escapeHtml(msg)}</div>`, 'Đóng').then(()=>null);
  }
  // -------------------- PDF rendering --------------------
  pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

  async function loadPdfFromArrayBuffer(buf, name) {
    try {
      setStatus('Đang tải PDF...');
      state.pdfData = buf.slice(0);
      const loadingTask = pdfjsLib.getDocument({ data: buf });
      state.pdfDoc = await loadingTask.promise;
      state.pageCount = state.pdfDoc.numPages;
      state.pageNum = 1;
      if (!state.projectName) { state.projectName = (name || 'Du an').replace(/\.pdf$/i,''); projectName.value = state.projectName; }
      emptyState.style.display = 'none';
      await renderCurrentPage();
      setStatus('Đã tải PDF. Hãy đặt tỉ lệ (px/m) rồi đánh dấu thiết bị.');
      refreshAll();
    } catch (e) {
      console.error(e);
      alertModal('Lỗi tải PDF', 'Không thể đọc file PDF. ' + (e && e.message ? e.message : ''));
      setStatus('Lỗi tải PDF.');
    }
  }

  async function renderCurrentPage() {
    if (!state.pdfDoc) return;
    const page = await state.pdfDoc.getPage(state.pageNum);
    const viewport = page.getViewport({ scale: 1 });
    state.pageViewport = { width: viewport.width, height: viewport.height };

    // Render at base scale 1.5 for sharpness, then we fit via Konva scale
    const renderScale = 1.5;
    const renderViewport = page.getViewport({ scale: renderScale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(renderViewport.width);
    canvas.height = Math.floor(renderViewport.height);
    const ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport: renderViewport }).promise;

    const dataUrl = canvas.toDataURL('image/png');
    await new Promise((resolve) => {
      const img = new window.Image();
      img.onload = function () {
        if (pdfImageNode) pdfImageNode.destroy();
        pdfImageNode = new Konva.Image({
          image: img,
          x: 0, y: 0,
          width: viewport.width,
          height: viewport.height,
          listening: false,
        });
        pdfLayer.destroyChildren();
        pdfLayer.add(pdfImageNode);
        stage.width(viewport.width);
        stage.height(viewport.height);
        applyZoom();
        pdfLayer.batchDraw();
        resolve();
      };
      img.src = dataUrl;
    });

    // sync per-page inputs
    const pd = getPageData();
    scalePxPerMInput.value = (state.settings.scalePxPerM || pd.scalePxPerM || '');
    pageNameInput.value = pd.name || ('Trang ' + state.pageNum);
    floorLevelInput.value = (pd.floorLevel ?? state.pageNum);
    floorHeightMInput.value = (pd.floorHeightM ?? state.settings.floorHeightM ?? 3.5);
    updatePageInfo();
    drawAll();
    renderCableDraftBox();
  }

  function applyZoom() {
    const z = state.zoom;
    stage.scale({ x: z, y: z });
    stage.size({ width: (state.pageViewport ? state.pageViewport.width : 800) * z, height: (state.pageViewport ? state.pageViewport.height : 600) * z });
    zoomInfo.textContent = Math.round(z * 100) + '%';
  }

  function updatePageInfo() {
    pageInfo.textContent = state.pdfDoc ? `Trang ${state.pageNum}/${state.pageCount}` : 'Chưa có PDF';
  }

  function fitToContainer() {
    if (!state.pageViewport) return;
    state.zoom = calculateFitZoom();
    applyZoom();
  }
  // -------------------- Drawing --------------------
  function clearSelection() { state.selected = null; renderSelectionProps(); }

  function drawAll() {
    drawRoutes();
    drawMarkers();
    drawUI();
    refreshTables();
    renderCableDraftBox();
  }

  function getDeviceById(id, pageNum=state.pageNum) { return getPageData(pageNum).devices.find(d => d.id === id); }
  function getHubById(id, pageNum=state.pageNum) { return getPageData(pageNum).hubs.find(h => h.id === id); }
  function findDevice(id) {
    for (const k of Object.keys(state.pages)) {
      const d = (state.pages[k].devices||[]).find(x=>x.id===id);
      if (d) return { item:d, pageNum:Number(k) };
    }
    return null;
  }
  function findHub(id) {
    for (const k of Object.keys(state.pages)) {
      const h = (state.pages[k].hubs||[]).find(x=>x.id===id);
      if (h) return { item:h, pageNum:Number(k) };
    }
    return null;
  }
  function getAllRoutes() {
    const out = [];
    Object.keys(state.pages).forEach(k => {
      const pd = state.pages[k];
      (pd.routes||[]).forEach(r => out.push({ ...r, devicePage: r.devicePage || Number(k), hubPage: r.hubPage || Number(k), _pageNum: Number(k) }));
    });
    return out;
  }
  function pageLabel(num) {
    const pd = getPageData(num);
    return pd.name || ('Trang ' + num);
  }

  function deviceColor(type) {
    if (type === 'camera') return '#2563eb';
    if (type === 'wifi') return '#0ea5a5';
    if (type === 'hub') return '#7c3aed';
    return '#ea580c';
  }
  function deviceIcon(type) {
    if (type === 'camera') return 'CAM';
    if (type === 'wifi') return 'WIFI';
    if (type === 'hub') return 'HUB';
    return 'DEV';
  }

  function drawMarkers() {
    markerLayer.destroyChildren();
    const pd = getPageData();

    function addMarker(item, kind) {
      const isHub = kind === 'hub';
      const type = isHub ? 'hub' : item.type;
      const color = deviceColor(type);
      const rot = Number(item.rotation) || 0;
      const isSelectedMarker = state.selected && state.selected.type === kind && state.selected.id === item.id && (state.selected.pageNum||state.pageNum) === state.pageNum;
      const g = new Konva.Group({
        x: item.x, y: item.y,
        draggable: state.tool === 'select' || isSelectedMarker,
        dragDistance: 4,
        id: `${kind}:${item.id}`
      });

      const isSel = state.selected && state.selected.type === kind && state.selected.id === item.id && (state.selected.pageNum||state.pageNum) === state.pageNum;
      if (isSel) {
        g.add(new Konva.Circle({ x:0, y:0, radius: 22, fill:'rgba(37,99,235,0.12)', stroke:'rgba(37,99,235,0.35)', strokeWidth:1, listening:false }));
      }

      if (type === 'camera') {
        // camera icon with FOV wedge (rotation = viewing direction)
        const fov = new Konva.Wedge({ x:0, y:0, radius: 34, angle: 60, rotation: rot - 30, fill:'rgba(37,99,235,0.18)', stroke:'rgba(37,99,235,0.35)', strokeWidth:1, listening:false });
        const body = new Konva.Rect({ x:-10, y:-7, width:20, height:14, fill:'#1f4fbf', cornerRadius:3, shadowColor:'rgba(0,0,0,0.25)', shadowBlur:3, shadowOpacity:0.3 });
        const lens = new Konva.Circle({ x:10, y:0, radius:5, fill:'#93c5fd', stroke:'#1f4fbf', strokeWidth:1.5 });
        const mount = new Konva.Line({ points:[-10,-6,-16,-10,-16,10,-10,6], fill:'#1f4fbf', closed:true });
        // rotate camera symbol
        const cam = new Konva.Group({ rotation: rot });
        cam.add(body); cam.add(mount); cam.add(lens);
        g.add(fov);
        g.add(cam);
        g.add(new Konva.Circle({ x:0, y:0, radius:2, fill:'#fff', listening:false }));
      } else if (type === 'wifi') {
        // wifi/AP icon
        g.add(new Konva.Circle({ x:0, y:0, radius:14, fill:'#ecfeff', stroke:'#0891b2', strokeWidth:2 }));
        g.add(new Konva.Arc({ x:0, y:4, innerRadius:8, outerRadius:9.5, angle:120, rotation:-150, fill:'#0891b2', listening:false }));
        g.add(new Konva.Arc({ x:0, y:4, innerRadius:4, outerRadius:5.5, angle:120, rotation:-150, fill:'#0891b2', listening:false }));
        g.add(new Konva.Circle({ x:0, y:6, radius:1.8, fill:'#0891b2', listening:false }));
        g.add(new Konva.Line({ points:[0,-8,0,-14], stroke:'#0891b2', strokeWidth:2, lineCap:'round', listening:false }));
        g.add(new Konva.Circle({ x:0, y:-15, radius:2, fill:'#0891b2', listening:false }));
      } else if (isHub) {
        g.add(new Konva.Rect({ x:-18, y:-14, width:36, height:28, fill:'#f5f3ff', stroke:'#7c3aed', strokeWidth:2, cornerRadius:4, shadowColor:'rgba(0,0,0,0.2)', shadowBlur:4, shadowOpacity:0.25 }));
        g.add(new Konva.Line({ points:[-10,-4,10,-4], stroke:'#7c3aed', strokeWidth:1.5, listening:false }));
        g.add(new Konva.Line({ points:[-10,2,10,2], stroke:'#7c3aed', strokeWidth:1.5, listening:false }));
        g.add(new Konva.Circle({ x:12, y:-4, radius:1.5, fill:'#22c55e', listening:false }));
        g.add(new Konva.Circle({ x:12, y:2, radius:1.5, fill:'#22c55e', listening:false }));
      } else {
        // generic device
        g.add(new Konva.Rect({ x:-12, y:-12, width:24, height:24, fill:'#fff7ed', stroke:'#ea580c', strokeWidth:2, cornerRadius:5 }));
        g.add(new Konva.Circle({ x:0, y:0, radius:4, fill:'#ea580c', listening:false }));
        g.add(new Konva.Line({ points:[0,-8,0,-4, -8,0,-4,0, 0,8,0,4, 8,0,4,0], stroke:'#ea580c', strokeWidth:1.2, listening:false }));
      }

      const name = new Konva.Text({ text: item.name || '', fontSize: 10, fill: '#1f2a3a', x: -45, y: 18, width: 90, align: 'center', listening: false });
      g.add(name);

      // Phones use the shared press-and-hold handler instead of Konva tap/click,
      // so a quick tap stays free for zoom/pan and never selects by accident.
      if (!isMobileLayout()) {
        g.on('click', (e) => {
          e.cancelBubble = true;
          if (state.tool === 'cable') { handleCableClickOnMarker(kind, item); return; }
          state.selected = { type: kind, id: item.id, pageNum: state.pageNum };
          renderSelectionProps();
          drawMarkers(); drawRoutes();
        });
      }
      g.on('dragend', (e) => {
        item.x = e.target.x();
        item.y = e.target.y();
        // update routes endpoints on this page
        if (!isHub) {
          (pd.routes||[]).forEach(r => { if (r.deviceId === item.id && r.points.length>0){ r.points[0] = [item.x,item.y]; } });
        } else {
          (pd.routes||[]).forEach(r => { if (r.hubId === item.id && (r.hubPage||state.pageNum)===state.pageNum && r.points.length>0){ r.points[r.points.length-1] = [item.x,item.y]; } });
        }
        drawRoutes();
        refreshTables();
      });
      g.on('mouseenter', () => { if (state.tool === 'select' || state.tool === 'cable') stage.container().style.cursor = 'pointer'; });
      g.on('mouseleave', () => { stage.container().style.cursor = defaultCursor(); });

      markerLayer.add(g);
    }

    pd.devices.forEach(d => addMarker(d, 'device'));
    pd.hubs.forEach(h => addMarker(h, 'hub'));
    markerLayer.batchDraw();
  }

  function routeColor(type) {
    if (type === 'camera') return '#2563eb';
    if (type === 'wifi') return '#0d9488';
    if (type === 'hub') return '#7c3aed';
    return '#ea580c';
  }

  function drawRoutes() {
    routeLayer.destroyChildren();
    const pd = getPageData();
    const placedLabels = [];
    (pd.routes||[]).forEach(route => {
      if (!route.points || route.points.length < 2) return;
      const isSel = state.selected && state.selected.type === 'route' && state.selected.id === route.id && (state.selected.pageNum||state.pageNum)===state.pageNum;
      const dev = findDevice(route.deviceId);
      const dtype = dev ? (dev.item.type || 'device') : 'device';
      const color = routeColor(dtype);
      const flat = route.points.flat();
      const line = new Konva.Line({
        id: 'route:' + route.id,
        points: flat,
        stroke: isSel ? '#dc2626' : color,
        strokeWidth: isSel ? 3 : 2.5,
        lineCap: 'round',
        lineJoin: 'round',
        hitStrokeWidth: 14,
        dash: dtype === 'wifi' ? [10,5] : undefined,
      });
      if (!isMobileLayout()) {
        line.on('click', (e) => {
          e.cancelBubble = true;
          if (state.tool === 'cable') return;
          state.selected = { type: 'route', id: route.id, pageNum: state.pageNum };
          renderSelectionProps(); drawRoutes(); drawMarkers();
        });
      }
      line.on('mouseenter', () => { stage.container().style.cursor = 'pointer'; });
      line.on('mouseleave', () => { stage.container().style.cursor = defaultCursor(); });
      routeLayer.add(line);

      // length label - avoid overlapping
      // Use the true midpoint of the whole polyline (first -> last), not the
      // middle point. For a 2-point route (device -> hub) that would otherwise
      // be placed exactly on the hub, where the hub icon covers the label.
      const p0 = route.points[0];
      const p1 = route.points[route.points.length - 1];
      const mid = { x: (p0[0] + p1[0]) / 2, y: (p0[1] + p1[1]) / 2 };
      const m = calcRouteMeters(route);
      const cross = (route.hubPage && route.devicePage && route.hubPage !== route.devicePage) ? ' (+thông tầng)' : '';
      const text = m.missingScale ? 'Chưa có tỉ lệ' : `${fmt(m.total,1)} m${cross}`;
      const w = Math.max(46, text.length * 6.2 + 14);
      const h = 20;
      let lx = mid[0] + 6;
      let ly = mid[1] - 10;
      let tries = 0;
      const overlaps = (a,b) => !(a.x+a.w < b.x || b.x+b.w < a.x || a.y+a.h < b.y || b.y+b.h < a.y);
      while (tries < 40 && placedLabels.some(r => overlaps({x:lx,y:ly,w,h}, r))) {
        ly += 22;
        if (tries === 12) { ly = mid[1] - 10; lx += 40; } // try another column
        tries++;
      }
      placedLabels.push({x:lx,y:ly,w,h});
      const label = new Konva.Label({ x: lx, y: ly, listening:false });
      label.add(new Konva.Tag({ fill: 'rgba(255,255,255,0.94)', stroke: color, cornerRadius:3 }));
      label.add(new Konva.Text({ text, fontSize: 10, padding: 3, fill: '#1f2a3a' }));
      routeLayer.add(label);
    });
    routeLayer.batchDraw();
  }

  function isMobileLayout() {
    return document.documentElement.classList.contains('force-mobile') || window.matchMedia('(max-width: 768px)').matches;
  }
  function clampZoom(z) { return Math.max(0.15, Math.min(5, z)); }
  function calculateFitZoom() {
    if (!state.pageViewport) return 1;
    const w = canvasContainer.clientWidth - 40;
    const h = canvasContainer.clientHeight - 40;
    return clampZoom(Math.min(w / state.pageViewport.width, h / state.pageViewport.height));
  }
  function zoomToPoint(newZoom, clientX, clientY, focalPage) {
    state.zoom = clampZoom(newZoom);
    applyZoom();
    const cRect = canvasContainer.getBoundingClientRect();
    const cs = getComputedStyle(canvasContainer);
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padT = parseFloat(cs.paddingTop) || 0;
    canvasContainer.scrollLeft = cRect.left + padL + focalPage.x * state.zoom - clientX;
    canvasContainer.scrollTop = cRect.top + padT + focalPage.y * state.zoom - clientY;
    setStatus('Zoom: ' + Math.round(state.zoom * 100) + '%');
  }
  function pagePointAtClient(clientX, clientY) {
    const r = stage.container().getBoundingClientRect();
    return { x: (clientX - r.left) / (state.zoom || 1), y: (clientY - r.top) / (state.zoom || 1) };
  }
  function updateMobileScaleButton() {
    if (!mConfirmScale) return;
    const show = isMobileLayout() && state.tool === 'scale' && state.scalePoints.length === 2;
    mConfirmScale.style.display = show ? 'inline-flex' : 'none';
  }
  function selectedCameraItem() {
    if (!state.selected || state.selected.type !== 'device') return null;
    const pageNum = state.selected.pageNum || state.pageNum;
    const item = getDeviceById(state.selected.id, pageNum);
    if (item && item.type === 'camera') return item;
    return null;
  }
  function setSelectedCameraRotation(delta) {
    const item = selectedCameraItem();
    if (!item) return;
    let rot = ((Number(item.rotation) || 0) + delta) % 360;
    if (rot < 0) rot += 360;
    item.rotation = rot;
    drawMarkers(); drawRoutes(); renderSelectionProps();
    updateMobileRotationControls();
    setStatus(`Góc camera: ${rot}°`);
  }
  function updateMobileRotationControls() {
    if (!isMobileLayout() || !mCameraRotControls) return;
    const item = selectedCameraItem();
    const show = !!item;
    if (mCameraRotControls) mCameraRotControls.style.display = show ? 'block' : 'none';
    if (!item) return;
    const rot = ((Number(item.rotation) || 0) % 360 + 360) % 360;
    if (mCamRotAngle) mCamRotAngle.textContent = rot + '°';
  }
  function nearScaleHandle(clientX, clientY) {
    if (state.tool !== 'scale' || !state.scalePoints.length) return false;
    const p = pagePointAtClient(clientX, clientY);
    const radius = 22 / (state.zoom || 1);
    return state.scalePoints.some(h => Math.hypot(h.x - p.x, h.y - p.y) < radius);
  }
  function touchHitsDraggable(clientX, clientY) {
    try {
      const r = stage.container().getBoundingClientRect();
      const shape = stage.getIntersection({ x: clientX - r.left, y: clientY - r.top });
      let n = shape;
      while (n) {
        if (typeof n.draggable === 'function' && n.draggable()) return true;
        n = n.getParent();
      }
    } catch (e) { /* ignore */ }
    return false;
  }

  function drawUI() {
    uiLayer.destroyChildren();
    updateMobileScaleButton();
    // scale points - on phones the 2 handles are draggable for fine tuning
    let scaleLine = null;
    let scaleDistText = null;
    const mobileScale = isMobileLayout();
    if (state.scalePoints.length === 2) {
      scaleLine = new Konva.Line({
        points: [state.scalePoints[0].x, state.scalePoints[0].y, state.scalePoints[1].x, state.scalePoints[1].y],
        stroke: '#10b981', strokeWidth: 2, dash: [6,4],
      });
      uiLayer.add(scaleLine);
    }
    if (state.scalePoints.length > 0) {
      state.scalePoints.forEach((p, i) => {
        const c = new Konva.Circle({
          x: p.x, y: p.y, radius: mobileScale ? 10 : 5,
          fill: '#10b981', stroke: '#fff', strokeWidth: mobileScale ? 2 : 1,
          draggable: mobileScale, hitStrokeWidth: 20,
        });
        c.on('dragmove', () => {
          state.scalePoints[i] = { x: c.x(), y: c.y() };
          const a = state.scalePoints[0], b = state.scalePoints[1];
          if (scaleLine && a && b) scaleLine.points([a.x, a.y, b.x, b.y]);
          if (scaleDistText && a && b) scaleDistText.text(`${fmt(dist(a,b),1)} px`);
          uiLayer.batchDraw();
        });
        c.on('dragend', () => {
          state.scalePoints[i] = { x: c.x(), y: c.y() };
          drawUI();
          setStatus('Đã chỉnh điểm. Bấm "✓ Nhập số mét" để lưu tỉ lệ.');
        });
        uiLayer.add(c);
        uiLayer.add(new Konva.Text({ x: p.x + 12, y: p.y - 12, text: String(i+1), fontSize: mobileScale ? 14 : 12, fill: '#065f46', fontStyle: 'bold' }));
      });
      if (state.scalePoints.length === 2) {
        const a = state.scalePoints[0], b = state.scalePoints[1];
        const lab = new Konva.Label({ x: (a.x+b.x)/2 + 8, y: (a.y+b.y)/2 + 8 });
        lab.add(new Konva.Tag({ fill:'#ecfdf5', stroke:'#34d399', cornerRadius:3 }));
        scaleDistText = new Konva.Text({ text: `${fmt(dist(a,b),1)} px`, fontSize: mobileScale ? 13 : 11, padding: mobileScale ? 6 : 3, fill:'#065f46' });
        lab.add(scaleDistText);
        uiLayer.add(lab);
      }
    }
    // cable draft (show only if draft belongs to current page)
    if (state.cableDraft && state.cableDraft.points.length > 0 && (state.cableDraft.devicePage||state.pageNum) === state.pageNum) {
      const pts = state.cableDraft.points.flat();
      if (pts.length >= 4) {
        uiLayer.add(new Konva.Line({ points: pts, stroke:'#2563eb', strokeWidth:2, dash:[8,4], lineCap:'round', lineJoin:'round' }));
      }
      state.cableDraft.points.forEach((p, idx) => {
        uiLayer.add(new Konva.Circle({ x:p[0], y:p[1], radius:4, fill: idx===0 ? '#2563eb' : '#93c5fd', stroke:'#1d4ed8', strokeWidth:1 }));
      });
      // rubber band to cursor
      const pos = getPointerPos();
      if (pos) {
        const last = state.cableDraft.points[state.cableDraft.points.length-1];
        uiLayer.add(new Konva.Line({ points:[last[0],last[1],pos.x,pos.y], stroke:'#60a5fa', strokeWidth:1.5, dash:[4,4] }));
      }
    }
    uiLayer.batchDraw();
  }
  // -------------------- Calculations --------------------
  function getScale(pageNum = state.pageNum) {
    const g = Number(state.settings.scalePxPerM);
    if (Number.isFinite(g) && g > 0) return g;
    const pd = getPageData(pageNum);
    const v = Number(pd.scalePxPerM);
    return (Number.isFinite(v) && v > 0) ? v : null;
  }

  function calcRouteMeters(route) {
    const devicePage = route.devicePage || state.pageNum;
    const scale = getScale(devicePage);
    if (!(Number.isFinite(scale) && scale > 0)) return { missingScale: true, devicePage };
    const px = polylineLength(route.points || []);
    const horizontalM = px / scale;
    const verticalM = Number(route.verticalRiseM) || 0;
    const riserM = route.riserManual ? (Number(route.riserM) || 0) : autoRiserForRoute(route);
    const base = horizontalM + verticalM + riserM;
    const slack = (Number(state.settings.slackPercent) || 0) / 100;
    const extra = Number(state.settings.extraPerDrop) || 0;
    const total = base * (1 + slack) + extra;
    return { px, horizontalM, verticalM, riserM, base, total, missingScale:false, devicePage };
  }

  function autoRiserForRoute(route) {
    const devPage = route.devicePage || state.pageNum;
    const hubPage = route.hubPage || devPage;
    const pA = getPageData(devPage);
    const pB = getPageData(hubPage);
    const levelDiff = Math.abs((Number(pA.floorLevel)||0) - (Number(pB.floorLevel)||0));
    const h = Number(pA.floorHeightM) || Number(state.settings.floorHeightM) || 0;
    return levelDiff * h;
  }

  function computeTotals(allPages=true) {
    const routes = allPages ? getAllRoutes() : getPageData().routes.map(r=>({ ...r, devicePage: state.pageNum, hubPage: r.hubPage||state.pageNum }));
    let total = 0;
    let any = false;
    let missingScale = false;
    const perCable = {};
    routes.forEach(r => {
      const m = calcRouteMeters(r);
      if (m.missingScale) { missingScale = true; return; }
      any = true;
      total += m.total;
      const key = r.cableType || 'Chưa chọn';
      if (!perCable[key]) perCable[key] = { count:0, total:0 };
      perCable[key].count += 1;
      perCable[key].total += m.total;
    });
    return { total, any, missingScale, perCable, count: routes.length };
  }
  // -------------------- Tables / side panel --------------------
  function refreshTables() {
    const pd = getPageData();
    const totals = computeTotals(true);
    const allRoutes = getAllRoutes();
    const allDevicesCount = Object.values(state.pages).reduce((s,p)=>s+(p.devices?p.devices.length:0),0);

    $('sumDevices').textContent = String(allDevicesCount);
    $('sumRoutes').textContent = String(allRoutes.length);
    $('sumLength').textContent = totals.any ? `${fmt(totals.total,2)} m` : (totals.missingScale ? 'Thiếu tỉ lệ' : '0 m');

    // Warning
    const warnings = [];
    const missingScalePages = [];
    const hasGlobal = Number(state.settings.scalePxPerM) > 0;
    if (!hasGlobal) {
      Object.keys(state.pages).forEach(k => { const p=state.pages[k]; if ((p.routes||[]).length>0 && !(Number(p.scalePxPerM)>0)) missingScalePages.push(p.name||('Trang '+k)); });
    }
    if (missingScalePages.length) warnings.push('Chưa có tỉ lệ (px/m). Bấm "Đặt tỉ lệ" rồi click 2 điểm kích thước trên bản vẽ và nhập số mét (chỉ cần làm 1 lần).');
    if (allRoutes.some(r => !r.cableType)) warnings.push('Có tuyến chưa chọn loại dây.');
    if (allRoutes.length === 0 && allDevicesCount > 0) warnings.push('Chưa có tuyến dây. Dùng "Vẽ dây": click thiết bị → click điểm gãy → click trung tâm (hoặc chọn hub rồi bấm "Kết thúc vào hub đang chọn").');
    const allHubsCount = Object.values(state.pages).reduce((s,p)=>s+(p.hubs?p.hubs.length:0),0);
    if (allHubsCount === 0 && (allDevicesCount > 0 || allRoutes.length > 0)) warnings.push('Chưa đặt trung tâm (NVR/tủ rack).');
    if (warnings.length) { calcWarning.style.display='block'; calcWarning.innerHTML = warnings.map(w=>`• ${escapeHtml(w)}`).join('<br>'); }
    else { calcWarning.style.display='none'; calcWarning.innerHTML=''; }

    // Routes table (all pages)
    if (allRoutes.length === 0) {
      routesTableBody.innerHTML = '<tr><td colspan="9" class="muted center">Chưa có tuyến dây.</td></tr>';
    } else {
      routesTableBody.innerHTML = allRoutes.map(r => {
        const dev = findDevice(r.deviceId);
        const hub = findHub(r.hubId);
        const m = calcRouteMeters(r);
        const cableOpts = ['Cat5e','Cat6','Cat6A','Fiber','Coaxial','Điện','Khác'];
        const opts = cableOpts.map(c => `<option value="${c}" ${r.cableType===c?'selected':''}>${c}</option>`).join('') + `<option value="" ${!r.cableType?'selected':''}>-- chọn --</option>`;
        const devName = dev ? dev.item.name : '(đã xóa)';
        const hubName = hub ? hub.item.name : '(đã xóa)';
        const pageName = (dev ? pageLabel(dev.pageNum) : pageLabel(r.devicePage||state.pageNum));
        const cross = (r.devicePage && r.hubPage && r.devicePage !== r.hubPage) ? ` <span class="badge">khác tầng</span>` : '';
        const riserVal = (r.riserM !== undefined && r.riserM !== null && r.riserM !== '') ? Number(r.riserM) : autoRiserForRoute(r);
        const vertTotal = (Number(r.verticalRiseM)||0) + (Number(riserVal)||0);
        return `<tr data-route-id="${r.id}" data-route-page="${r.devicePage}">
          <td>${escapeHtml(devName)}</td>
          <td>${escapeHtml(pageName)}${cross}</td>
          <td>${escapeHtml(hubName)}</td>
          <td><select class="route-cable">${opts}</select></td>
          <td>${m.missingScale?'<span class="muted">thiếu tỉ lệ</span>':fmt(m.horizontalM,2)}</td>
          <td><input class="route-rise num" type="number" min="0" step="0.1" value="${fmt(vertTotal,2)}" title="Đi đứng trong tầng + thông tầng (m)"></td>
          <td>${m.missingScale?'-':fmt((m.total - m.base),2)}</td>
          <td><strong>${m.missingScale?'-':fmt(m.total,2)}</strong></td>
          <td><button class="icon-btn route-del" title="Xóa tuyến">✕</button></td>
        </tr>`;
      }).join('');

      routesTableBody.querySelectorAll('tr[data-route-id]').forEach(tr => {
        const id = tr.getAttribute('data-route-id');
        const pageNum = Number(tr.getAttribute('data-route-page'));
        const route = (getPageData(pageNum).routes||[]).find(x=>x.id===id);
        if (!route) return;
        tr.querySelector('.route-cable').addEventListener('change', (e)=>{ route.cableType = e.target.value; refreshTables(); drawRoutes(); });
        tr.querySelector('.route-rise').addEventListener('change', (e)=>{
          // store as manual total vertical (rise + riser) by putting into verticalRiseM and zeroing riserM
          route.verticalRiseM = Number(e.target.value)||0;
          route.riserM = 0;
          route.riserManual = true;
          refreshTables(); drawRoutes();
        });
        tr.querySelector('.route-del').addEventListener('click', ()=>{ deleteRouteById(id, pageNum); });
      });
    }

    // Cable summary
    const keys = Object.keys(totals.perCable);
    if (keys.length === 0) {
      cableSummaryBody.innerHTML = '<tr><td colspan="3" class="muted center">-</td></tr>';
    } else {
      cableSummaryBody.innerHTML = keys.map(k=>{
        const it = totals.perCable[k];
        return `<tr><td>${escapeHtml(k)}</td><td>${it.count}</td><td><strong>${fmt(it.total,2)}</strong></td></tr>`;
      }).join('') + `<tr><td><strong>Tổng cộng</strong></td><td><strong>${allRoutes.length}</strong></td><td><strong>${fmt(totals.total,2)} m</strong></td></tr>`;
    }

    // Devices table (all pages)
    const allItems = [];
    Object.keys(state.pages).forEach(k => {
      const p = state.pages[k];
      (p.devices||[]).forEach(d=> allItems.push({name:d.name, type:d.type, page:p.name||('Trang '+k)}));
      (p.hubs||[]).forEach(h=> allItems.push({name:h.name, type:'hub', page:p.name||('Trang '+k)}));
    });
    if (allItems.length === 0) {
      devicesTableBody.innerHTML = '<tr><td colspan="3" class="muted center">-</td></tr>';
    } else {
      devicesTableBody.innerHTML = allItems.map(d => `<tr><td>${escapeHtml(d.name||'')}</td><td>${escapeHtml(typeLabel(d.type))}</td><td>${escapeHtml(d.page)}</td></tr>`).join('');
    }
  }

  function typeLabel(t){
    return ({camera:'Camera', wifi:'WiFi/AP', device:'Thiết bị khác', hub:'Trung tâm'})[t] || t;
  }

  function renderSelectionProps() {
    const sel = state.selected;
    if (!sel) { selectionProps.innerHTML = '<span class="muted">Chưa chọn đối tượng. (Mẹo: dùng công cụ "Chọn" để kéo vị trí, hoặc bấm Xóa.)</span>'; return; }
    const pageNum = sel.pageNum || state.pageNum;
    const pd = getPageData(pageNum);
    if (sel.type === 'device' || sel.type === 'hub') {
      const item = sel.type === 'hub' ? getHubById(sel.id, pageNum) : getDeviceById(sel.id, pageNum);
      if (!item) { selectionProps.innerHTML = '<span class="muted">Đối tượng không tồn tại.</span>'; return; }
      selectionProps.innerHTML = `
        <div class="small muted">Trang: ${escapeHtml(pageLabel(pageNum))}</div>
        <label>Tên</label>
        <input id="propName" type="text" value="${escapeHtml(item.name||'')}" />
        ${sel.type==='device' ? `<label>Loại</label>
        <select id="propType">
          <option value="camera" ${item.type==='camera'?'selected':''}>Camera</option>
          <option value="wifi" ${item.type==='wifi'?'selected':''}>WiFi/AP</option>
          <option value="device" ${item.type==='device'?'selected':''}>Thiết bị khác</option>
        </select>` : `<div class="muted small">Loại: Trung tâm (NVR/tủ rack)</div>`}
        ${(sel.type==='device' && item.type==='camera') ? `
        <label>Hướng quan sát camera (độ)</label>
        <div class="row">
          <input id="propRotation" type="range" min="0" max="359" value="${Number(item.rotation)||0}" style="flex:1;" />
          <input id="propRotationNum" type="number" min="0" max="359" value="${Number(item.rotation)||0}" style="width:72px;" />
        </div>
        <div class="muted small">0° = sang phải, 90° = xuống, 180° = trái, 270° = lên.</div>` : ''}
        <label>Ghi chú</label>
        <input id="propNote" type="text" value="${escapeHtml(item.note||'')}" placeholder="Ghi chú (tùy chọn)" />
        <div class="muted small" style="margin-top:8px;">Mẹo: kéo icon để đổi vị trí. Bấm "Xóa đối tượng" nếu đặt sai.</div>`;
      $('propName').addEventListener('input', e=>{ item.name = e.target.value; drawMarkers(); refreshTables(); });
      const pt = $('propType'); if (pt) pt.addEventListener('change', e=>{ item.type = e.target.value; if(item.type==='camera' && item.rotation===undefined) item.rotation=0; drawMarkers(); drawRoutes(); refreshTables(); renderSelectionProps(); });
      const pr = $('propRotation'); const prn = $('propRotationNum');
      if (pr) { const syncRot = (val)=>{ item.rotation = ((Number(val)%360)+360)%360; pr.value=item.rotation; if(prn) prn.value=item.rotation; drawMarkers(); updateMobileRotationControls(); }; pr.addEventListener('input', e=>syncRot(e.target.value)); if(prn) prn.addEventListener('input', e=>syncRot(e.target.value)); }
      $('propNote').addEventListener('input', e=>{ item.note = e.target.value; });
    } else if (sel.type === 'route') {
      const r = (pd.routes||[]).find(x=>x.id===sel.id);
      if (!r) { selectionProps.innerHTML = '<span class="muted">Tuyến không tồn tại.</span>'; return; }
      const dev = findDevice(r.deviceId); const hub = findHub(r.hubId);
      const autoRiser = autoRiserForRoute(r);
      const riserManual = !!r.riserManual;
      const riserVal = (r.riserM !== undefined && r.riserM !== null && r.riserM !== '') ? Number(r.riserM) : autoRiser;
      selectionProps.innerHTML = `
        <div class="small"><strong>Tuyến dây</strong></div>
        <div class="small muted">Từ: ${escapeHtml(dev?dev.item.name:'?')} (${escapeHtml(dev?pageLabel(dev.pageNum):'?')}) → ${escapeHtml(hub?hub.item.name:'?')} (${escapeHtml(hub?pageLabel(hub.pageNum):'?')})</div>
        <label>Loại dây</label>
        <select id="propCable">
          ${['','Cat5e','Cat6','Cat6A','Fiber','Coaxial','Điện','Khác'].map(c=>`<option value="${c}" ${r.cableType===c?'selected':''}>${c||'-- chọn --'}</option>`).join('')}
        </select>
        <label>Cao độ lắp/đi đứng trong tầng (m)</label>
        <input id="propRise" type="number" min="0" step="0.1" value="${Number(r.verticalRiseM)||0}" />
        <label>Thông tầng / đi đứng liên tầng (m)</label>
        <input id="propRiser" type="number" min="0" step="0.1" value="${Number(riserVal)||0}" />
        <div class="muted small">Tự tính theo chênh tầng: ${fmt(autoRiser,2)} m. Sửa số này nếu cần.</div>
        <label>Ghi chú</label>
        <input id="propNote" type="text" value="${escapeHtml(r.note||'')}" />
        <div class="muted small" style="margin-top:8px;">Bấm "Xóa đối tượng" để xóa tuyến.</div>`;
      $('propCable').addEventListener('change', e=>{ r.cableType=e.target.value; refreshTables(); drawRoutes(); });
      $('propRise').addEventListener('change', e=>{ r.verticalRiseM=Number(e.target.value)||0; refreshTables(); drawRoutes(); });
      $('propRiser').addEventListener('change', e=>{ r.riserM=Number(e.target.value)||0; r.riserManual=true; refreshTables(); drawRoutes(); });
      $('propNote').addEventListener('input', e=>{ r.note=e.target.value; });
    }
    updateMobileRotationControls();
  }

  function deleteRouteById(id, pageNum=state.pageNum){
    const pd = getPageData(pageNum);
    pd.routes = (pd.routes||[]).filter(r=>r.id!==id);
    if (state.selected && state.selected.type==='route' && state.selected.id===id) state.selected=null;
    renderSelectionProps(); drawAll();
  }
  function deleteRoute(id){ deleteRouteById(id, state.pageNum); }

  function deleteSelected(){
    const sel = state.selected; if (!sel) return;
    const pageNum = sel.pageNum || state.pageNum;
    const pd = getPageData(pageNum);
    if (sel.type==='device') {
      pd.devices = pd.devices.filter(d=>d.id!==sel.id);
      // remove routes referencing this device across pages
      Object.keys(state.pages).forEach(k=>{ state.pages[k].routes = (state.pages[k].routes||[]).filter(r=>r.deviceId!==sel.id); });
    } else if (sel.type==='hub') {
      pd.hubs = pd.hubs.filter(h=>h.id!==sel.id);
      Object.keys(state.pages).forEach(k=>{ state.pages[k].routes = (state.pages[k].routes||[]).filter(r=>r.hubId!==sel.id); });
    } else if (sel.type==='route') {
      pd.routes = (pd.routes||[]).filter(r=>r.id!==sel.id);
    }
    state.selected = null;
    renderSelectionProps(); drawAll();
  }

  function duplicateSelected(){
    const sel = state.selected; if (!sel) return;
    const pageNum = sel.pageNum || state.pageNum;
    const pd = getPageData(pageNum);
    if (sel.type==='device') {
      const src = pd.devices.find(d=>d.id===sel.id); if (!src) return;
      const copy = { ...src, id: uid('dev'), name: src.name + ' copy', x: src.x+20, y: src.y+20, rotation: Number(src.rotation)||0 };
      pd.devices.push(copy); state.selected={type:'device', id:copy.id, pageNum};
    } else if (sel.type==='hub') {
      const src = pd.hubs.find(h=>h.id===sel.id); if (!src) return;
      const copy = { ...src, id: uid('hub'), name: src.name + ' copy', x: src.x+20, y: src.y+20 };
      pd.hubs.push(copy); state.selected={type:'hub', id:copy.id, pageNum};
    }
    drawAll(); renderSelectionProps();
  }
  // -------------------- Tool handling --------------------
  function setTool(tool) {
    state.tool = tool;
    document.querySelectorAll('.tool-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.tool === tool));
    toolHint.textContent = toolHints[tool] || '';
    stage.container().style.cursor = defaultCursor();
    // cancel drafts when switching away
    if (tool !== 'scale') { state.scalePoints = []; drawUI(); }
    if (tool !== 'cable') { state.cableDraft = null; drawUI(); }
    updateMobileScaleButton();
    setStatus(toolHints[tool] || 'Sẵn sàng.');
  }

  function defaultCursor() {
    if (state.tool === 'pan') return 'grab';
    if (['camera','wifi','device','hub','scale','cable'].includes(state.tool)) return 'crosshair';
    return 'default';
  }

  function nextDeviceName(type) {
    const prefix = type==='camera' ? 'Cam' : type==='wifi' ? 'WiFi' : 'TB';
    let maxN = 0;
    Object.values(state.pages).forEach(p => (p.devices||[]).forEach(d => {
      if (d.type !== type) return;
      const m = String(d.name||'').match(/^.*?(\d+)\s*$/);
      // also accept "Cam 3" style
      const m2 = String(d.name||'').match(new RegExp('^' + prefix.replace(/[.*+?^${}()|[\]\\]/g,'\\$&') + '\\s*(\\d+)$','i'));
      const n = m2 ? Number(m2[1]) : (m ? Number(m[1]) : 0);
      if (Number.isFinite(n)) maxN = Math.max(maxN, n);
    }));
    // fallback: count devices of this type across all pages
    if (maxN === 0) {
      const count = Object.values(state.pages).reduce((s2,p)=>s2 + (p.devices||[]).filter(d=>d.type===type).length, 0);
      maxN = count;
    }
    return `${prefix} ${maxN + 1}`;
  }

  function nextHubName() {
    let maxN = 0;
    Object.values(state.pages).forEach(p => (p.hubs||[]).forEach(h => {
      const m = String(h.name||'').match(/^Trung\s*t[âa]m\s+(\d+)$/i);
      if (m) maxN = Math.max(maxN, Number(m[1]));
    }));
    return `Trung tâm ${maxN + 1}`;
  }

  function addDeviceAt(pos, type) {
    const pd = getPageData();
    const name = nextDeviceName(type);
    const item = { id: uid('dev'), type, name, x: pos.x, y: pos.y, note:'', rotation: type==='camera' ? 0 : 0 };
    pd.devices.push(item);
    state.selected = { type:'device', id:item.id, pageNum: state.pageNum };
    drawAll(); renderSelectionProps();
  }

  function addHubAt(pos) {
    const pd = getPageData();
    const item = { id: uid('hub'), type:'hub', name: nextHubName(), x: pos.x, y: pos.y, note:'' };
    pd.hubs.push(item);
    state.selected = { type:'hub', id:item.id, pageNum: state.pageNum };
    drawAll(); renderSelectionProps();
  }

  async function openScaleModal() {
    if (state.scalePoints.length < 2) return;
    const p1 = state.scalePoints[0], p2 = state.scalePoints[1];
    const pxDist = dist(p1,p2);
    const res = await showModal('Đặt tỉ lệ', `
      <div class="small muted">Khoảng cách 2 điểm bạn vừa chọn: <strong>${fmt(pxDist,1)} px</strong></div>
      <label>Khoảng cách thực tế giữa 2 điểm này (m)</label>
      <input id="realMeters" type="number" min="0.01" step="0.01" placeholder="VD: 5 (hoặc 1.2)" />
      <div class="small muted" style="margin-top:8px;">Nhập đúng số mét theo kích thước ghi trên bản vẽ (ví dụ 5m). Nếu kích thước ghi mm thì đổi ra mét (5000mm = 5).</div>
    `, 'Lưu tỉ lệ');
    const metersVal = (res && typeof res === 'object') ? res.realMeters : res;
    if (metersVal !== null && metersVal !== undefined && String(metersVal).trim() !== '') {
      const m = Number(metersVal);
      if (Number.isFinite(m) && m > 0) {
        const pxPerM = pxDist / m;
        state.settings.scalePxPerM = Number(pxPerM.toFixed(4));
        getPageData().scalePxPerM = state.settings.scalePxPerM; // sync
        scalePxPerMInput.value = state.settings.scalePxPerM;
        setStatus(`Đã đặt tỉ lệ chung: ${fmt(pxPerM,2)} px/m (áp dụng cho tất cả trang/tầng).`);
        refreshTables(); drawRoutes(); drawUI();
      } else {
        setStatus('Giá trị không hợp lệ. Tỉ lệ chưa được đặt.');
      }
    } else {
      setStatus('Đã hủy đặt tỉ lệ.');
    }
    state.scalePoints = [];
    drawUI();
  }

  async function handleScaleClick(pos) {
    state.scalePoints.push({x:pos.x, y:pos.y});
    if (state.scalePoints.length < 2) {
      setStatus(`Đã chọn điểm 1. ${actionWord().toLowerCase()} vào điểm thứ 2 (có thể chụp 2 ngón để phóng to trước).`);
      drawUI();
      return;
    }
    drawUI();
    if (isMobileLayout()) {
      setStatus('Đã chọn 2 điểm. Kéo 2 mũi tên xanh cho khớp kích thước, rồi bấm "✓ Nhập số mét".');
      return;
    }
    await openScaleModal();
  }

  function handleCableClickOnMarker(kind, item) {
    const pd = getPageData();
    if (!state.cableDraft) {
      if (kind !== 'device') { setStatus(`Hãy ${actionWord().toLowerCase()} chọn một THIẾT BỊ trước, sau đó ${actionWord().toLowerCase()} đến trung tâm.`); return; }
      // start draft from device center
      state.cableDraft = { deviceId: item.id, devicePage: state.pageNum, points: [[item.x, item.y]] };
      setStatus(`Đang vẽ dây từ "${item.name}". ${actionWord().toLowerCase()} để thêm điểm gãy, ${actionWord().toLowerCase()} vào TRUNG TÂM để hoàn tất. (Esc để hủy)`);
      drawUI(); renderCableDraftBox();
      return;
    }
    // if clicking a hub, finish
    if (kind === 'hub') {
      finishCableToHub(item, state.pageNum);
      return;
    }
    // clicking device while drafting: ignore (or could switch) 
    if (kind === 'device') {
      setStatus(`Đang vẽ dây: hãy ${actionWord().toLowerCase()} các điểm gãy hoặc ${actionWord().toLowerCase()} vào TRUNG TÂM để kết thúc (hoặc chọn hub tầng khác rồi bấm "Kết thúc vào hub đang chọn").`);
    }
  }

  function finishCableToHub(hubItem, hubPageNum) {
    if (!state.cableDraft) { setStatus('Chưa có tuyến dây đang vẽ.'); return; }
    const draft = state.cableDraft;
    const devPage = draft.devicePage || state.pageNum;
    const pd = getPageData(devPage);
    const points = draft.points.map(p=>[p[0],p[1]]);
    if (points.length < 1) { setStatus('Tuyến dây chưa có điểm.'); return; }
    // if hub on same page, end at hub position; if different page, keep last point (riser point) as end
    if (hubPageNum === devPage) {
      const last = points[points.length-1];
      if (!last || last[0] !== hubItem.x || last[1] !== hubItem.y) points.push([hubItem.x, hubItem.y]);
    } else {
      // ensure at least 2 points for a visible segment
      if (points.length < 2) points.push([points[0][0]+10, points[0][1]+10]);
    }
    if (points.length < 2) { setStatus('Tuyến dây cần ít nhất 2 điểm.'); return; }
    const route = {
      id: uid('route'),
      deviceId: draft.deviceId,
      devicePage: devPage,
      hubId: hubItem.id,
      hubPage: hubPageNum,
      cableType: 'Cat6',
      points: points,
      verticalRiseM: Number(state.settings.defaultRise) || 0,
      riserM: 0,
      riserManual: false,
      note: ''
    };
    // auto riser by floor difference
    route.riserM = autoRiserForRoute(route);
    pd.routes.push(route);
    state.cableDraft = null;
    state.selected = { type:'route', id: route.id, pageNum: devPage };
    setStatus('Đã tạo tuyến dây. Bạn có thể chỉnh loại dây/chiều cao đi đứng/thông tầng ở bảng bên phải.');
    drawAll(); renderSelectionProps(); renderCableDraftBox();
  }

  function konvaNodeAt(clientX, clientY) {
    if (!state.pdfDoc) return null;
    const r = stage.container().getBoundingClientRect();
    try { return stage.getIntersection({ x: clientX - r.left, y: clientY - r.top }); }
    catch (e) { return null; }
  }

  function ancestorWithId(node, prefix) {
    let n = node;
    while (n) {
      const id = typeof n.id === 'function' ? n.id() : '';
      if (id && id.startsWith(prefix)) return { node: n, id };
      n = n.getParent();
    }
    return null;
  }

  // One place for every canvas action, shared by PC click and phone long-press.
  function applyCanvasAction(pos, target) {
    const marker = ancestorWithId(target, 'device:') || ancestorWithId(target, 'hub:');
    if (marker) {
      const kind = marker.id.split(':')[0];
      const id = marker.id.slice(kind.length + 1);
      const found = kind === 'hub' ? findHub(id) : findDevice(id);
      if (!found) return;
      if (state.tool === 'cable') { handleCableClickOnMarker(kind, found.item); return; }
      state.selected = { type: kind, id, pageNum: state.pageNum };
      renderSelectionProps(); drawMarkers(); drawRoutes();
      return;
    }
    const route = ancestorWithId(target, 'route:');
    if (route && state.tool !== 'cable') {
      state.selected = { type: 'route', id: route.id.slice(6), pageNum: state.pageNum };
      renderSelectionProps(); drawRoutes(); drawMarkers();
      return;
    }

    switch (state.tool) {
      case 'scale':
        handleScaleClick(pos);
        break;
      case 'camera':
        addDeviceAt(pos, 'camera');
        break;
      case 'wifi':
        addDeviceAt(pos, 'wifi');
        break;
      case 'device':
        addDeviceAt(pos, 'device');
        break;
      case 'hub':
        addHubAt(pos);
        break;
      case 'cable':
        if (state.cableDraft) {
          if ((state.cableDraft.devicePage || state.pageNum) !== state.pageNum) {
            setStatus('Bạn đang ở trang khác với trang bắt đầu vẽ dây. Quay lại đúng trang thiết bị hoặc bấm "Hủy vẽ".');
            return;
          }
          state.cableDraft.points.push([pos.x, pos.y]);
          drawUI(); renderCableDraftBox();
          setStatus(`Đã thêm điểm gãy. ${actionWord().toLowerCase()} tiếp hoặc ${actionWord().toLowerCase()} vào TRUNG TÂM để hoàn tất.`);
        } else {
          setStatus(`Chọn một THIẾT BỊ để bắt đầu vẽ dây (${actionWord()} vào thiết bị).`);
        }
        break;
      case 'select':
        clearSelection(); drawMarkers(); drawRoutes();
        break;
      case 'pan':
        break;
    }
  }

  function handleStageClick(e) {
    if (state.touchMoved) return; // ignore tap that was actually a pan/pinch
    if (e && e.evt && e.evt.sourceCapabilities && e.evt.sourceCapabilities.firesTouchEvents) return;
    if (state.suppressClick) { state.suppressClick = false; return; }
    if (!state.pdfDoc) { setStatus('Hãy tải PDF trước.'); return; }
    const pos = getPointerPos();
    if (!pos) return;
    const now = Date.now();
    const last = state.lastStageClick;
    if (last && now - last.t < 350 && Math.hypot(pos.x - last.x, pos.y - last.y) < 15) return;
    state.lastStageClick = { t: now, x: pos.x, y: pos.y };
    applyCanvasAction(pos, e.target);
  }

  // -------------------- Press-and-hold actions (phone) --------------------
  let activeHold = null;
  let holdDoneTimer = null;

  function holdIndicatorReset() {
    if (!holdIndicator) return;
    holdIndicator.classList.remove('active', 'done');
    holdIndicator.style.setProperty('--p', '0');
  }
  function holdIndicatorStart(clientX, clientY) {
    if (!holdIndicator) return;
    if (holdDoneTimer) { clearTimeout(holdDoneTimer); holdDoneTimer = null; }
    holdIndicator.style.left = clientX + 'px';
    holdIndicator.style.top = clientY + 'px';
    holdIndicatorReset();
    holdIndicator.classList.add('active');
  }
  function holdIndicatorTick() {
    if (!activeHold || !holdIndicator) return;
    const p = Math.min(1, (Date.now() - activeHold.t0) / HOLD_MS);
    holdIndicator.style.setProperty('--p', p.toFixed(3));
    if (p < 1) activeHold.raf = requestAnimationFrame(holdIndicatorTick);
  }
  function cancelHold() {
    if (!activeHold) return;
    clearTimeout(activeHold.timer);
    if (activeHold.raf) cancelAnimationFrame(activeHold.raf);
    activeHold = null;
    holdIndicatorReset();
  }
  function completeHold() {
    const h = activeHold;
    activeHold = null;
    if (!h) return;
    if (h.raf) cancelAnimationFrame(h.raf);
    applyCanvasAction(h.pos, konvaNodeAt(h.x, h.y));
    if (holdIndicator) {
      holdIndicator.classList.add('done');
      holdIndicator.style.setProperty('--p', '1');
      holdDoneTimer = setTimeout(holdIndicatorReset, 180);
    }
  }
  function startHold(ev) {
    if (!isMobileLayout() || !state.pdfDoc) return;
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if (ev.pointerType === 'touch' && !ev.isPrimary) { cancelHold(); return; }
    if (nearScaleHandle(ev.clientX, ev.clientY)) return; // let the blue handles be dragged
    const r = stage.container().getBoundingClientRect();
    if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) return;

    cancelHold();
    const pos = pagePointAtClient(ev.clientX, ev.clientY);
    if (!pos) return;
    activeHold = {
      id: ev.pointerId, x: ev.clientX, y: ev.clientY, pos,
      t0: Date.now(), timer: null, raf: null
    };
    holdIndicatorStart(ev.clientX, ev.clientY);
    activeHold.raf = requestAnimationFrame(holdIndicatorTick);
    activeHold.timer = setTimeout(completeHold, HOLD_MS);
  }
  function setupHoldGestures() {
    canvasContainer.addEventListener('pointerdown', startHold, true);
    canvasContainer.addEventListener('pointermove', (ev) => {
      if (!activeHold || ev.pointerId !== activeHold.id) return;
      if (Math.hypot(ev.clientX - activeHold.x, ev.clientY - activeHold.y) > HOLD_MOVE_TOL) cancelHold();
    }, true);
    const release = (ev) => {
      if (activeHold && ev.pointerId === activeHold.id) cancelHold();
    };
    canvasContainer.addEventListener('pointerup', release, true);
    canvasContainer.addEventListener('pointercancel', release, true);
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
  }

  // Touch gestures: 1 finger pans, 2 fingers pinch-zoom, double-tap zooms.
  function setupTouchGestures() {
    let single = null;
    let pinch = null;
    let lastTap = { t: 0, x: 0, y: 0 };
    const pt = t => ({ x: t.clientX, y: t.clientY });
    const dd = (a,b) => Math.hypot(a.x-b.x, a.y-b.y);

    canvasContainer.addEventListener('touchstart', (e) => {
      state.touchMoved = false;
      if (!state.pdfDoc) return;
      if (e.touches.length === 1) {
        const p = pt(e.touches[0]);
        const now = Date.now();
        state.lastTouchTime = now;
        // Synthetic mouse events from this touch must not be treated as a new tap.
        if (now - lastTap.t < 320 && dd(p, lastTap) < 28) {
          e.preventDefault();
          state.touchMoved = true;
          lastTap.t = 0;
          const target = state.zoom < 0.95 ? state.zoom * 1.8 : calculateFitZoom();
          zoomToPoint(target, p.x, p.y, pagePointAtClient(p.x, p.y));
          return;
        }
        lastTap = { t: now, x: p.x, y: p.y };
        const skip = touchHitsDraggable(p.x, p.y) || nearScaleHandle(p.x, p.y);
        single = { start: p, sl: canvasContainer.scrollLeft, st: canvasContainer.scrollTop, skip };
      } else if (e.touches.length === 2) {
        e.preventDefault();
        single = null;
        state.touchMoved = true;
        const a = pt(e.touches[0]), b = pt(e.touches[1]);
        const mid = { x:(a.x+b.x)/2, y:(a.y+b.y)/2 };
        pinch = { dist: Math.max(1, dd(a,b)), zoom: state.zoom, focal: pagePointAtClient(mid.x, mid.y) };
      }
    }, { passive: false });

    canvasContainer.addEventListener('touchmove', (e) => {
      if (!state.pdfDoc) return;
      if (e.touches.length === 2 && pinch) {
        e.preventDefault();
        const a = pt(e.touches[0]), b = pt(e.touches[1]);
        const mid = { x:(a.x+b.x)/2, y:(a.y+b.y)/2 };
        zoomToPoint(pinch.zoom * dd(a,b) / pinch.dist, mid.x, mid.y, pinch.focal);
        state.touchMoved = true;
        return;
      }
      if (e.touches.length === 1 && single && !single.skip) {
        const p = pt(e.touches[0]);
        const dx = p.x - single.start.x, dy = p.y - single.start.y;
        if (Math.hypot(dx, dy) > 5) {
          e.preventDefault();
          state.touchMoved = true;
          canvasContainer.scrollLeft = single.sl - dx;
          canvasContainer.scrollTop = single.st - dy;
        }
      }
    }, { passive: false });

    const endTouch = (e) => {
      if (e.touches.length < 2) pinch = null;
      if (e.touches.length === 0) {
        setTimeout(() => { state.touchMoved = false; }, 80);
      }
    };
    canvasContainer.addEventListener('touchend', endTouch);
    canvasContainer.addEventListener('touchcancel', endTouch);
  }

  // Pan by dragging scroll container when tool=pan
  function setupPan() {
    let dragging = false; let start = null;
    canvasContainer.addEventListener('mousedown', (ev) => {
      if (state.tool !== 'pan') return;
      dragging = true; start = { x: ev.clientX, y: ev.clientY, sl: canvasContainer.scrollLeft, st: canvasContainer.scrollTop };
      canvasContainer.style.cursor = 'grabbing';
    });
    window.addEventListener('mousemove', (ev) => {
      if (!dragging) return;
      canvasContainer.scrollLeft = start.sl - (ev.clientX - start.x);
      canvasContainer.scrollTop = start.st - (ev.clientY - start.y);
    });
    window.addEventListener('mouseup', () => { if (dragging) { dragging=false; canvasContainer.style.cursor=''; } });
  }
  // -------------------- Export / Save --------------------
  function buildProjectData() {
    return {
      version: 1,
      projectName: projectName.value || state.projectName || '',
      settings: { ...state.settings },
      pageNum: state.pageNum,
      pages: state.pages,
      // embed PDF as base64 if present (so project is portable)
      pdfBase64: state.pdfData ? arrayBufferToBase64(state.pdfData) : null,
      exportedAt: new Date().toISOString(),
    };
  }

  function arrayBufferToBase64(buffer) {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }
  function base64ToArrayBuffer(base64) {
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  async function downloadBlob(blob, filename) {
    // Android WebView bridge (APK wrapper) - saves via native downloader
    if (window.Android && typeof window.Android.saveBase64File === 'function') {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      window.Android.saveBase64File(filename, blob.type || 'application/octet-stream', base64);
      return;
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href), 1000);
  }

  async function saveProject() {
    const data = buildProjectData();
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const name = (data.projectName || 'cctv-project').replace(/[^a-zA-Z0-9-_]+/g,'_');
    await downloadBlob(blob, name + '.cctvproj.json');
    setStatus('Đã lưu file dự án (.json).');
  }

  async function openProjectFile(file) {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      state.projectName = data.projectName || '';
      projectName.value = state.projectName;
      state.settings = { ...state.settings, ...(data.settings||{}) };
      // backward compat: if no global scale, pick first page scale
      if (!state.settings.scalePxPerM) {
        const k = Object.keys(data.pages||{}).find(x => Number((data.pages[x]||{}).scalePxPerM)>0);
        if (k) state.settings.scalePxPerM = Number(data.pages[k].scalePxPerM);
      }
      slackPercentInput.value = state.settings.slackPercent;
      extraPerDropInput.value = state.settings.extraPerDrop;
      defaultRiseInput.value = state.settings.defaultRise;
      state.pages = data.pages || {};
      state.pageNum = data.pageNum || 1;
      if (data.pdfBase64) {
        const buf = base64ToArrayBuffer(data.pdfBase64);
        await loadPdfFromArrayBuffer(buf, (state.projectName||'project') + '.pdf');
        // loadPdfFromArrayBuffer sets pageNum to 1; restore
        if (data.pageNum && data.pageNum >=1 && data.pageNum <= state.pageCount) {
          state.pageNum = data.pageNum;
          await renderCurrentPage();
        }
        // restore page scale values already in state.pages
        const pd = getPageData(); scalePxPerMInput.value = pd.scalePxPerM || '';
        drawAll();
      } else {
        refreshAll();
      }
      setStatus('Đã mở dự án.');
    } catch (e) {
      console.error(e);
      alertModal('Lỗi mở dự án', 'File dự án không hợp lệ.');
    }
  }

  function getStageDataUrl(pixelRatio=2) {
    // ensure selection ring not confusing? keep as is
    // export current stage at current page content
    return stage.toDataURL({ pixelRatio });
  }

  async function exportPng() {
    if (!state.pdfDoc) { alertModal('Chưa có bản vẽ', 'Hãy tải PDF trước.'); return; }
    const url = getStageDataUrl(2);
    const a = document.createElement('a');
    a.href = url; a.download = (projectName.value || 'ban-ve') + '_trang' + state.pageNum + '.png';
    // handled by downloadBlob path for web; keep simple fallback
    const res = await fetch(url); const blob = await res.blob(); await downloadBlob(blob, a.download);
    setStatus('Đã xuất PNG bản vẽ đã đánh dấu.');
  }
  async function capturePageImage(pageNum) {
    // render page to temp stage and restore current page
    const prevPageNum = state.pageNum;
    const prevSelected = state.selected;
    const prevDraft = state.cableDraft;
    state.pageNum = pageNum;
    await renderCurrentPage();
    drawAll();
    const img = getStageDataUrl(2);
    // restore
    state.pageNum = prevPageNum;
    state.selected = prevSelected;
    state.cableDraft = prevDraft;
    await renderCurrentPage();
    drawAll();
    return img;
  }

  async function exportPdfReport() {
    if (!state.pdfDoc) { alertModal('Chưa có bản vẽ', 'Hãy tải PDF trước.'); return; }
    const totals = computeTotals(true);
    const allRoutes = getAllRoutes();
    const hasGlobalScale = Number(state.settings.scalePxPerM) > 0;
    const missingScalePages = [];
    if (!hasGlobalScale) {
      Object.keys(state.pages).forEach(k => { const p=state.pages[k]; if ((p.routes||[]).length>0 && !(Number(p.scalePxPerM)>0)) missingScalePages.push(p.name||('Trang '+k)); });
    }
    if (missingScalePages.length) {
      await alertModal('Thiếu tỉ lệ', 'Chưa có tỉ lệ (px/m). Hãy bấm "Đặt tỉ lệ" (click 2 điểm có kích thước trên bản vẽ rồi nhập số mét). Chỉ cần đặt 1 lần cho cả nhà.');
      return;
    }
    if (allRoutes.length === 0) {
      const go = await showModal('Chưa có tuyến dây', '<div class="small">Bạn chưa vẽ tuyến dây nào. Vẫn xuất báo cáo bản vẽ đánh dấu?</div>', 'Xuất');
      if (go === null) return;
    }

    setStatus('Đang tạo báo cáo PDF...');
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 10;
    const pname = projectName.value || state.projectName || 'Chua dat ten';

    // Cover: include annotated drawing for pages that have content (or current page)
    const pageNums = Object.keys(state.pages).map(Number).sort((a,b)=>a-b).filter(n => {
      const p=state.pages[String(n)];
      return (p.devices&&p.devices.length)||(p.hubs&&p.hubs.length)||(p.routes&&p.routes.length);
    });
    const pagesToExport = pageNums.length ? pageNums : [state.pageNum];
    const originalPage = state.pageNum;

    for (let i=0; i<pagesToExport.length; i++) {
      const pnum = pagesToExport[i];
      if (i>0) doc.addPage('a4','landscape');
      state.pageNum = pnum;
      await renderCurrentPage();
      drawAll();
      const pd = getPageData(pnum);
      doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
      doc.text('BAN VE DA DANH DAU - ' + (pd.name || ('Trang '+pnum)), margin, 12);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(9);
      const effScale = getScale(pnum) || 0;
      doc.text(`Du an: ${pname} | Tang/Khu vuc: ${pd.name||('Trang '+pnum)} | Ti le: ${fmt(effScale,2)} px/m (chung) | Cao do tang: ${pd.floorLevel ?? ''} | Cao 1 tang: ${fmt(Number(pd.floorHeightM)||0,2)} m`, margin, 18);
      const imgData = getStageDataUrl(2);
      const imgArea = { x: margin, y: 22, w: pageW - margin*2, h: pageH - 22 - 10 };
      const imgProps = doc.getImageProperties(imgData);
      const ratio = Math.min(imgArea.w / imgProps.width, imgArea.h / imgProps.height);
      const drawW = imgProps.width * ratio;
      const drawH = imgProps.height * ratio;
      const drawX = imgArea.x + (imgArea.w - drawW) / 2;
      const drawY = imgArea.y;
      doc.setDrawColor(180); doc.rect(drawX-0.5, drawY-0.5, drawW+1, drawH+1);
      doc.addImage(imgData, 'PNG', drawX, drawY, drawW, drawH, undefined, 'FAST');
      doc.setFontSize(8); doc.setTextColor(90);
      doc.text('Vi tri thiet bi/trung tam/duong di day duoc danh dau tren ban ve.', margin, pageH - 4);
      doc.setTextColor(0);
    }

    // restore page
    state.pageNum = originalPage;
    await renderCurrentPage();
    drawAll();

    // --- Calculations page ---
    doc.addPage('a4', 'landscape');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
    doc.text('BANG TINH TOAN CHIEU DAI DAY', margin, 14);
    doc.setFont('helvetica','normal'); doc.setFontSize(10);
    doc.text(`Du an: ${pname}   |   Tong tuyen: ${allRoutes.length}   |   Tong chieu dai (da du phong): ${fmt(totals.total,2)} m`, margin, 21);
    doc.text(`Du phong: ${state.settings.slackPercent}% + ${state.settings.extraPerDrop}m/dau noi | Chieu cao moi tang mac dinh: ${fmt(Number(state.settings.floorHeightM)||0,2)} m`, margin, 26);

    const summaryRows = Object.keys(totals.perCable).map(k => [k, String(totals.perCable[k].count), fmt(totals.perCable[k].total,2)]);
    summaryRows.push(['TONG CONG', String(allRoutes.length), fmt(totals.total,2)]);
    doc.autoTable({
      startY: 30,
      head: [['Loai day', 'So tuyen', 'Tong (m)']],
      body: summaryRows,
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 9, cellPadding: 2 },
      headStyles: { fillColor: [37,99,235] },
      margin: { left: margin, right: margin },
      tableWidth: 120,
    });

    const detailRows = allRoutes.map((r, idx) => {
      const dev = findDevice(r.deviceId);
      const hub = findHub(r.hubId);
      const m = calcRouteMeters(r);
      const riser = (r.riserM !== undefined && r.riserM !== null && r.riserM !== '') ? Number(r.riserM) : autoRiserForRoute(r);
      return [
        String(idx+1),
        dev ? dev.item.name : '(da xoa)',
        dev ? pageLabel(dev.pageNum) : '-',
        hub ? hub.item.name : '(da xoa)',
        hub ? pageLabel(hub.pageNum) : '-',
        r.cableType || '-',
        m.missingScale ? '-' : fmt(m.horizontalM,2),
        fmt((Number(r.verticalRiseM)||0) + (Number(riser)||0),2),
        m.missingScale ? '-' : fmt(m.total - m.base,2),
        m.missingScale ? '-' : fmt(m.total,2),
        r.note || ''
      ];
    });
    const y2 = (doc.lastAutoTable ? doc.lastAutoTable.finalY : 30) + 8;
    doc.setFont('helvetica','bold'); doc.setFontSize(11);
    doc.text('Chi tiet tuyen day (bao gom thong tang)', margin, y2);
    doc.autoTable({
      startY: y2 + 2,
      head: [['#','Thiet bi','Tang thiet bi','Trung tam','Tang TT','Loai day','Ngang (m)','Dung+thong tang (m)','Du phong (m)','Tong (m)','Ghi chu']],
      body: detailRows.length ? detailRows : [['-','Khong co tuyen day','','','','','','','','','']],
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 7.5, cellPadding: 1.5, overflow: 'linebreak' },
      headStyles: { fillColor: [55,65,81] },
      margin: { left: margin, right: margin },
    });

    const y3 = (doc.lastAutoTable ? doc.lastAutoTable.finalY : y2) + 8;
    if (y3 < pageH - 30) {
      doc.setFont('helvetica','bold'); doc.setFontSize(11);
      doc.text('Danh sach thiet bi / trung tam', margin, y3);
      const devRows = [];
      Object.keys(state.pages).forEach(k => {
        const p = state.pages[k];
        (p.devices||[]).forEach(d => devRows.push([d.name, typeLabel(d.type), p.name||('Trang '+k), d.note||'']));
        (p.hubs||[]).forEach(h => devRows.push([h.name, 'Trung tam', p.name||('Trang '+k), h.note||'']));
      });
      doc.autoTable({
        startY: y3 + 2,
        head: [['Ten','Loai','Trang/Tang','Ghi chu']],
        body: devRows.length ? devRows : [['-','-','-','']],
        theme: 'grid',
        styles: { font:'helvetica', fontSize: 8, cellPadding: 1.8 },
        headStyles: { fillColor: [14,165,165] },
        margin: { left: margin, right: margin },
        tableWidth: 170,
      });
    }

    const y4 = (doc.lastAutoTable ? doc.lastAutoTable.finalY : y3) + 8;
    doc.setFont('helvetica','normal'); doc.setFontSize(8); doc.setTextColor(80);
    const note = `Cong thuc: Tong = (Ngang/ti le + Cao do lap/di dung trong tang + Thong tang) x (1 + ${state.settings.slackPercent}%) + ${state.settings.extraPerDrop} m (du phong dau noi/trung tam). Thong tang tu tinh = |chenh cao do tang| x chieu cao moi tang.`;
    if (y4 < pageH - 8) doc.text(note, margin, y4);
    doc.setTextColor(0);

    const name = (pname || 'bao-cao').replace(/[^a-zA-Z0-9-_]+/g,'_');
    const pdfBlob = doc.output('blob');
    await downloadBlob(pdfBlob, name + '_bao-cao.pdf');
    setStatus('Đã xuất báo cáo PDF (kèm bản vẽ đánh dấu và bảng tính).');
  }
  // -------------------- Mobile layout --------------------
  const mobileOrigins = new Map();
  function moveForMobile(el, target) {
    if (!el) return;
    if (!mobileOrigins.has(el)) mobileOrigins.set(el, { parent: el.parentNode, next: el.nextSibling });
    if (el.parentNode !== target) target.appendChild(el);
  }
  function restoreFromMobile(el) {
    if (!el) return;
    const o = mobileOrigins.get(el);
    if (o && el.parentNode !== o.parent) o.parent.insertBefore(el, o.next);
  }
  function setMobileTab(tab) {
    document.body.classList.toggle('sheet-settings', tab === 'settings');
    document.body.classList.toggle('sheet-results', tab === 'results');
    document.querySelectorAll('[data-mobile-tab]').forEach(b => {
      b.classList.toggle('active', b.dataset.mobileTab === tab);
    });
  }
  function setupMobileLayout() {
    const isMobile = isMobileLayout();
    const grid = document.querySelector('.tool-grid');
    if (isMobile) {
      moveForMobile(grid, mobileToolbar);
      moveForMobile(pageNavRow, mobileCanvasControls);
      moveForMobile(zoomRow, mobileCanvasControls);
      if (pageSectionTitle) pageSectionTitle.style.display = 'none';
      requestAnimationFrame(() => {
        const topbar = document.querySelector('.topbar');
        if (topbar) document.documentElement.style.setProperty('--mobile-top', Math.round(topbar.getBoundingClientRect().height) + 'px');
      });
    } else {
      restoreFromMobile(grid);
      restoreFromMobile(pageNavRow);
      restoreFromMobile(zoomRow);
      if (pageSectionTitle) pageSectionTitle.style.display = '';
      document.body.classList.remove('sheet-settings', 'sheet-results');
    }
  }

  // -------------------- Events / init --------------------
  function renderCableDraftBox() {
    if (mFinishCable) mFinishCable.style.display = state.cableDraft ? 'inline-flex' : 'none';
    if (mCancelCable) mCancelCable.style.display = state.cableDraft ? 'inline-flex' : 'none';
    if (!cableDraftBox) return;
    if (!state.cableDraft) {
      cableDraftBox.innerHTML = `Chưa vẽ. Chọn công cụ <b>Vẽ dây</b> rồi ${actionWord().toLowerCase()} vào 1 thiết bị để bắt đầu.`;
      btnFinishCableToHub.style.display = 'none';
      btnCancelCable.style.display = 'none';
      return;
    }
    const d = state.cableDraft;
    const dev = findDevice(d.deviceId);
    const devName = dev ? dev.item.name : '(thiết bị)';
    const devPage = dev ? pageLabel(dev.pageNum) : '?';
    const hubSel = (state.selected && state.selected.type==='hub') ? findHub(state.selected.id) : null;
    cableDraftBox.innerHTML = `Đang vẽ từ: <b>${escapeHtml(devName)}</b> (${escapeHtml(devPage)})<br>Điểm đã chọn: ${d.points.length}<br>` +
      (hubSel ? `Hub đang chọn: <b>${escapeHtml(hubSel.item.name)}</b> (${escapeHtml(pageLabel(hubSel.pageNum))})` : `Chưa chọn hub đích. Bạn có thể chọn hub (ở bất kỳ tầng nào) rồi bấm "Kết thúc vào hub đang chọn".`);
    btnFinishCableToHub.style.display = 'inline-flex';
    btnCancelCable.style.display = 'inline-flex';
  }

  function refreshAll() {
    updatePageInfo();
    const pd = getPageData();
    scalePxPerMInput.value = state.settings.scalePxPerM || pd.scalePxPerM || '';
    pageNameInput.value = pd.name || ('Trang ' + state.pageNum);
    floorLevelInput.value = (pd.floorLevel ?? state.pageNum);
    floorHeightMInput.value = (pd.floorHeightM ?? state.settings.floorHeightM ?? 3.5);
    slackPercentInput.value = state.settings.slackPercent;
    extraPerDropInput.value = state.settings.extraPerDrop;
    defaultRiseInput.value = state.settings.defaultRise;
    projectName.value = state.projectName || '';
    refreshTables();
    renderSelectionProps();
    renderCableDraftBox();
  }

  function bindEvents() {
    // tool buttons
    document.querySelectorAll('.tool-btn').forEach(btn => {
      btn.addEventListener('click', () => setTool(btn.dataset.tool));
    });

    // pdf input
    pdfInput.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const buf = await file.arrayBuffer();
      await loadPdfFromArrayBuffer(buf, file.name);
      fitToContainer();
      pdfInput.value = '';
    });

    projectInput.addEventListener('change', async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      await openProjectFile(file);
      projectInput.value = '';
    });

    btnSaveProject.addEventListener('click', saveProject);
    btnExportPdf.addEventListener('click', exportPdfReport);
    btnExportPng.addEventListener('click', exportPng);
    if (btnCheckUpdate) btnCheckUpdate.addEventListener('click', manualCheckUpdate);
    if (btnApplyUpdate) btnApplyUpdate.addEventListener('click', applyAppUpdate);

    prevPage.addEventListener('click', async () => {
      if (!state.pdfDoc || state.pageNum <= 1) return;
      state.pageNum--; await renderCurrentPage(); drawAll();
    });
    nextPage.addEventListener('click', async () => {
      if (!state.pdfDoc || state.pageNum >= state.pageCount) return;
      state.pageNum++; await renderCurrentPage(); drawAll();
    });
    zoomIn.addEventListener('click', () => { state.zoom = Math.min(4, state.zoom * 1.2); applyZoom(); });
    zoomOut.addEventListener('click', () => { state.zoom = Math.max(0.2, state.zoom / 1.2); applyZoom(); });
    zoomFit.addEventListener('click', fitToContainer);

    // settings
    projectName.addEventListener('input', e => { state.projectName = e.target.value; });
    pageNameInput.addEventListener('input', e => { const pd=getPageData(); pd.name = e.target.value; updatePageInfo(); refreshTables(); renderCableDraftBox(); });
    floorLevelInput.addEventListener('change', e => { const pd=getPageData(); pd.floorLevel = Number(e.target.value); refreshTables(); drawRoutes(); renderCableDraftBox(); });
    floorHeightMInput.addEventListener('change', e => { const pd=getPageData(); pd.floorHeightM = Number(e.target.value)||0; state.settings.floorHeightM = pd.floorHeightM; refreshTables(); drawRoutes(); renderCableDraftBox(); });
    scalePxPerMInput.addEventListener('change', e => {
      const v = Number(e.target.value);
      state.settings.scalePxPerM = (Number.isFinite(v) && v > 0) ? v : null;
      // keep per-page value in sync for backward compat
      getPageData().scalePxPerM = state.settings.scalePxPerM;
      refreshTables(); drawRoutes();
      setStatus(state.settings.scalePxPerM ? `Đã đặt tỉ lệ chung: ${state.settings.scalePxPerM} px/m (áp dụng mọi trang)` : 'Đã xóa tỉ lệ.');
    });
    slackPercentInput.addEventListener('change', e => { state.settings.slackPercent = Number(e.target.value)||0; refreshTables(); drawRoutes(); });
    extraPerDropInput.addEventListener('change', e => { state.settings.extraPerDrop = Number(e.target.value)||0; refreshTables(); drawRoutes(); });
    defaultRiseInput.addEventListener('change', e => { state.settings.defaultRise = Number(e.target.value)||0; });

    btnDeleteSelected.addEventListener('click', () => { if (!state.selected) { setStatus('Chưa chọn đối tượng để xóa.'); return; } deleteSelected(); });
    btnDuplicateSelected.addEventListener('click', () => { duplicateSelected(); });
    btnFinishCableToHub.addEventListener('click', () => {
      if (!state.cableDraft) { setStatus('Chưa có tuyến dây đang vẽ.'); return; }
      const sel = state.selected;
      if (!sel || sel.type !== 'hub') { setStatus('Hãy chọn 1 HUB (ở tầng nào cũng được) rồi bấm nút này.'); return; }
      const hubFound = findHub(sel.id);
      if (!hubFound) { setStatus('Không tìm thấy hub đã chọn.'); return; }
      finishCableToHub(hubFound.item, hubFound.pageNum);
    });
    btnCancelCable.addEventListener('click', () => { state.cableDraft=null; drawUI(); renderCableDraftBox(); setStatus('Đã hủy vẽ dây.'); });
    if (mFinishCable) mFinishCable.addEventListener('click', () => btnFinishCableToHub.click());
    if (mCancelCable) mCancelCable.addEventListener('click', () => btnCancelCable.click());
    if (mConfirmScale) mConfirmScale.addEventListener('click', (e) => { e.stopPropagation(); openScaleModal(); });
    if (mCamRotMinus) mCamRotMinus.addEventListener('click', () => setSelectedCameraRotation(-15));
    if (mCamRotPlus) mCamRotPlus.addEventListener('click', () => setSelectedCameraRotation(15));
    document.querySelectorAll('[data-mobile-tab]').forEach(b => {
      b.addEventListener('click', () => setMobileTab(b.dataset.mobileTab));
    });

    // stage events
    // On phones Konva emits both a `tap` and a synthetic `click` for one touch;
    // handling only `tap` there prevents duplicate points. PC keeps `click`.
    // PC keeps normal click. Phones use press-and-hold below, so quick taps
    // stay free for zoom/pan and toolbar buttons.
    if (!isMobileLayout()) stage.on('click', handleStageClick);
    // On phones, quick taps on empty space add a cable waypoint while the
    // cable tool is active; other tools still need the 1s hold.
    if (isMobileLayout()) {
      stage.on('tap', (e) => {
        if (state.tool !== 'cable') return;
        handleStageClick(e);
      });
    }
    stage.on('mousemove', () => {
      const pos = getPointerPos();
      if (pos) cursorPos.textContent = `x: ${pos.x.toFixed(0)}, y: ${pos.y.toFixed(0)} px`;
      if (state.cableDraft) drawUI(); // update rubber band
    });
    stage.on('mouseleave', () => { cursorPos.textContent = ''; });

    // mouse wheel zoom (ctrl) or scroll
    canvasContainer.addEventListener('wheel', (e) => {
      if (!state.pdfDoc) return;
      if (e.ctrlKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.1 : 0.9;
        state.zoom = Math.max(0.2, Math.min(5, state.zoom * factor));
        applyZoom();
      }
    }, { passive: false });

    // keyboard
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (state.cableDraft) { state.cableDraft = null; drawUI(); setStatus('Đã hủy vẽ dây.'); }
        if (state.scalePoints.length) { state.scalePoints = []; drawUI(); setStatus('Đã hủy đặt tỉ lệ.'); }
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && state.selected) {
        const tag = (document.activeElement && document.activeElement.tagName) || '';
        if (['INPUT','SELECT','TEXTAREA'].includes(tag)) return;
        deleteSelected();
      }
    });

    window.addEventListener('resize', () => { setupMobileLayout(); });
    setupPan();
    setupTouchGestures();
    setupHoldGestures();
  }

  const APP_VERSION = 'v1.4.5';
  // -------------------- PWA update --------------------
  let pendingSW = null;
  function showUpdateBanner(show){ if (updateBanner) updateBanner.style.display = show ? 'flex' : 'none'; }
  async function manualCheckUpdate(){
    if (!('serviceWorker' in navigator)) { setStatus('Trình duyệt không hỗ trợ cập nhật kiểu PWA.'); return; }
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) { setStatus('Chưa có service worker. Hãy mở app qua web/server một lần để kích hoạt.'); return; }
    await reg.update();
    if (reg.waiting) { pendingSW = reg.waiting; showUpdateBanner(true); setStatus('Đã phát hiện bản cập nhật.'); }
    else setStatus('Đang kiểm tra... nếu có bản mới, banner cập nhật sẽ hiện ra.');
  }
  function applyAppUpdate(){
    if (pendingSW) { pendingSW.postMessage({type:'SKIP_WAITING'}); return; }
    // fallback
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then(reg => { if (reg && reg.waiting) reg.waiting.postMessage({type:'SKIP_WAITING'}); else window.location.reload(); });
    } else { window.location.reload(); }
  }
  function initPWAUpdate(){
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.addEventListener('controllerchange', () => { window.location.reload(); });
    navigator.serviceWorker.getRegistration().then(reg => {
      if (!reg) return;
      if (reg.waiting) { pendingSW = reg.waiting; showUpdateBanner(true); }
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            pendingSW = reg.waiting || nw;
            showUpdateBanner(true);
            setStatus('Có bản cập nhật mới. Bấm "Cập nhật ngay" để áp dụng.');
          }
        });
      });
    });
  }

  function init() {
    bindEvents();
    setupMobileLayout();
    initPWAUpdate();
    setTool('select');
    refreshAll();
    const v = document.getElementById('appVersion'); if (v) v.textContent = APP_VERSION;
    if (apkVersionEl) {
      if (window.Android && typeof window.Android.getApkVersion === 'function') {
        apkVersionEl.textContent = 'APK ' + window.Android.getApkVersion() + ' • app nằm trên nút Home/Back';
        apkVersionEl.classList.remove('old');
      } else if (window.Android) {
        apkVersionEl.textContent = 'APK cũ: hãy cài đè bản mới để app không bị nút Home/Back che';
        apkVersionEl.classList.add('old');
      }
    }
    setStatus('Sẵn sàng. Hãy tải file PDF bản vẽ để bắt đầu.');
    // expose for debug
    window.__cctvState = state;
    window.__cctvDebug = { renderSelectionProps, updateMobileRotationControls, setSelectedCameraRotation, selectedCameraItem };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

})();


