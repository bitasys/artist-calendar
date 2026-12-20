(() => {
  const get = id => document.getElementById("import-" + id);
  const fields = { title:"稿件名称", client:"单主昵称", deadline:"正式截稿（YYYY-MM-DD）", price:"单价（元）", link:"订单链接", note:"备注" };
  let images = [], busy = false, preview = null, loaded = false;

  function status(message, error = false) {
    get("status").textContent = message;
    get("status").hidden = !message;
    get("status").classList.toggle("error", error);
  }

  function invalidate() {
    preview = null;
    get("apply").disabled = true;
  }

  async function work(action) {
    if (busy) return;
    busy = true;
    const buttons = ["clear","ocr","config","extract","add","preview","apply"];
    buttons.forEach(id => get(id).disabled = true);
    const rowControls = Array.from(get('rows').querySelectorAll('input,textarea,select,button'));
    rowControls.forEach(control => control.disabled = true);
    try { await action(); }
    catch (error) { status(error.message, true); }
    finally {
      busy = false;
      buttons.forEach(id => get(id).disabled = false);
      rowControls.forEach(control => control.disabled = false);
      get("apply").disabled = !preview;
    }
  }

  function renderImages() {
    get("thumbs").replaceChildren();
    images.forEach((source, index) => {
      const card = document.createElement("div");
      card.className = "import-thumb";
      const picture = new Image();
      picture.src = source;
      picture.alt = "截图 " + (index + 1);
      const remove = document.createElement("button");
      remove.textContent = "移除";
      remove.addEventListener("click", () => {
        if (busy) return;
        images.splice(index, 1);
        get("text").value = "";
        renderImages();
      });
      card.append(picture, remove);
      get("thumbs").append(card);
    });
  }

  async function addFiles(files) {
    if (busy) return;
    await work(async () => {
      for (const file of files) {
        if (images.length >= 8) { status("最多添加 8 张截图。", true); break; }
        if (!/^image\/(png|jpeg|webp|bmp)$/.test(file.type) || file.size > 15000000) {
          status("请选择小于 15 MB 的 PNG、JPG、WebP 或 BMP 文件。", true);
          continue;
        }
        images.push(await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error("读取图片失败。"));
          reader.readAsDataURL(file);
        }));
        get("text").value = "";
      }
      renderImages();
    });
  }

  function mode() {
    return document.querySelector('[name="import-mode"]:checked').value;
  }

  function config() {
    return {base_url:get("base").value.trim(), model:get("model").value.trim()};
  }

  function addRow(values = {}) {
    invalidate();
    const row = document.createElement("div");
    row.className = "import-row";
    const head = document.createElement("div");
    head.className = "import-row-head";
    const selection = document.createElement("label");
    selection.className = "check";
    const selected = document.createElement("input");
    selected.type = "checkbox";
    selected.checked = true;
    selected.dataset.importSelect = "";
    selection.append(selected, "导入此订单");
    const remove = document.createElement("button");
    remove.textContent = "移除";
    remove.onclick = () => { if (!busy) { row.remove(); invalidate(); } };
    head.append(selection, remove);
    const targetLabel = document.createElement("label");
    targetLabel.className = "field";
    targetLabel.append("写入方式");
    const target = document.createElement("select");
    target.dataset.target = "";
    target.add(new Option("新建订单", ""));
    for (const order of state?.orders || []) {
      const option = new Option(order.title + " · " + (order.deadline || "未设截稿") + " #" + order.id, String(order.id));
      option.dataset.deadline = order.deadline || "";
      target.add(option);
    }
    targetLabel.append(target);
    const grid = document.createElement("div");
    grid.className = "import-fields";
    for (const [key, caption] of Object.entries(fields)) {
      const label = document.createElement("label");
      label.className = "field" + (["title","link","note"].includes(key) ? " wide" : "");
      label.append(caption);
      const input = document.createElement(key === "note" ? "textarea" : "input");
      input.dataset.orderField = key;
      input.value = values[key] ?? "";
      if (key === "price") input.inputMode = "decimal";
      if (key === "note") input.rows = 2;
      label.append(input);
      grid.append(label);
    }
    const confirm = document.createElement("label");
    confirm.className = "check";
    confirm.hidden = true;
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.dataset.deadlineConfirm = "";
    const description = document.createElement("span");
    confirm.append(checkbox, description);
    function updateTarget() {
      const oldDeadline = target.selectedOptions[0]?.dataset.deadline || "";
      const newDeadline = row.querySelector('[data-order-field="deadline"]').value.trim();
      confirm.hidden = !(target.value && newDeadline && newDeadline !== oldDeadline);
      description.textContent = "确认修改正式截稿日期（" + (oldDeadline || "未设置") + " → " + newDeadline + "）";
      checkbox.checked = false;
    }
    target.addEventListener("change", updateTarget);
    row.append(head, targetLabel, grid, confirm);
    row.querySelector('[data-order-field="deadline"]').addEventListener("input", updateTarget);
    row.addEventListener("input", invalidate);
    row.addEventListener("change", invalidate);
    get("rows").append(row);
  }

  function collect() {
    const orders = [];
    for (const row of get("rows").children) {
      if (!row.querySelector("[data-import-select]").checked) continue;
      const order = {};
      const target = row.querySelector("[data-target]");
      if (target.value) order.id = Number(target.value);
      for (const input of row.querySelectorAll("[data-order-field]")) {
        const value = input.value.trim();
        if (value) order[input.dataset.orderField] = value;
      }
      if (!order.id && !order.title) throw new Error("请填写新订单的名称。");
      if (!order.id && !order.deadline) throw new Error("请核对新订单的正式截稿日期。");
      if (order.deadline && !/^\d{4}-\d{2}-\d{2}$/.test(order.deadline)) throw new Error("日期须使用 YYYY-MM-DD 格式。");
      if (order.id && order.deadline && order.deadline !== target.selectedOptions[0].dataset.deadline) {
        if (!row.querySelector("[data-deadline-confirm]").checked) throw new Error("请确认修改正式截稿日期。");
        order.expected_deadline = target.selectedOptions[0].dataset.deadline;
        order.confirm_deadline = true;
      }
      orders.push(order);
    }
    if (!orders.length) throw new Error("请选择需要写入的订单。");
    return orders;
  }

  document.querySelector('[data-tab="import"]').addEventListener("click", () => {
    if (loaded) return;
    work(async () => {
      const settings = await rpc("ai_config");
      get("base").value = settings.base_url;
      get("model").value = settings.model;
      loaded = true;
    });
  });
  document.addEventListener("paste", event => {
    if (get("paste").closest("[hidden]")) return;
    const files = Array.from(event.clipboardData?.files || []).filter(file => file.type.startsWith("image/"));
    if (files.length) { event.preventDefault(); addFiles(files); }
  });
  get("files").addEventListener("change", event => {
    addFiles(Array.from(event.target.files));
    event.target.value = "";
  });
  get("paste").addEventListener("dragover", event => {
    event.preventDefault();
    get("paste").classList.add("dragging");
  });
  get("paste").addEventListener("dragleave", () => get("paste").classList.remove("dragging"));
  get("paste").addEventListener("drop", event => {
    event.preventDefault();
    get("paste").classList.remove("dragging");
    addFiles(Array.from(event.dataTransfer.files));
  });
  get("clear").onclick = () => { images = []; get("text").value = ""; renderImages(); };
  for (const radio of document.querySelectorAll('[name="import-mode"]')) {
    radio.onchange = () => {
      const ocr = mode() === "ocr";
      get("ocr-panel").hidden = !ocr;
      get("image-warning").hidden = ocr;
      get("extract").textContent = ocr ? "发送文本给 AI" : "发送原图给 AI";
    };
  }
  get("ocr").onclick = () => work(async () => {
    status("正在本机识别截图…");
    get("text").value = await rpc("ocr_images", {images});
    status("识别完成。请核对文字，按需删除不想发送的信息。");
  });
  get("config").onclick = () => work(async () => {
    await rpc("ai_config", config());
    status("已保存地址与模型。密钥仅保留在当前会话。");
  });
  get("extract").onclick = () => work(async () => {
    if (get("rows").children.length && !window.confirm("将替换当前待核对订单，继续吗？")) return;
    status("正在等待 AI 返回订单…");
    const payload = {...config(), api_key:get("key").value, mode:mode()};
    if (payload.mode === "ocr") payload.text = get("text").value;
    else payload.images = images;
    const rows = await rpc("ai_extract", payload);
    get("rows").replaceChildren();
    invalidate();
    rows.forEach(addRow);
    status("提取到 " + rows.length + " 笔订单，请逐笔核对后写入。");
  });
  get("add").onclick = () => addRow();
  get("preview").onclick = () => work(async () => {
    invalidate();
    const orders = collect();
    const result = await rpc("agent_apply", {orders, dry_run:true});
    if (JSON.stringify(collect()) !== JSON.stringify(orders)) throw new Error("待核对订单已修改，请重新核对。");
    preview = JSON.stringify(orders);
    status(result.results.map(item => (item.action === "create" ? "新建 " : "更新 ") + item.order.title + " · " + (item.order.deadline || "未设截稿")).join("\n"));
  });
  get("apply").onclick = () => work(async () => {
    const orders = collect();
    if (preview !== JSON.stringify(orders)) throw new Error("请重新核对待写入订单。");
    invalidate();
    const result = await rpc("agent_apply", {orders, dry_run:false});
    for (const row of Array.from(get("rows").children)) {
      if (row.querySelector("[data-import-select]").checked) row.remove();
    }
    await refresh();
    status("已写入 " + result.results.length + " 笔订单。");
  });
})();
