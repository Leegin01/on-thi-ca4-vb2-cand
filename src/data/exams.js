(function () {
  const baseExams = window.CA4_EXAMS || [];
  const extraEssays = [].concat(
    window.CA4_EXTRA_ESSAYS || [],
    window.CA4_EXTRA_ESSAYS_2 || [],
    window.CA4_EXTRA_ESSAYS_100 || [],
    window.CA4_ESSAYS_BATCH_1 || [],
    window.CA4_ESSAYS_BATCH_2 || [],
    window.CA4_ESSAYS_BATCH_4 || [],
    window.CA4_ESSAYS_BATCH_5 || [],
    window.CA4_ESSAYS_BATCH_6 || [],
    window.CA4_ESSAYS_BATCH_7 || [],
    window.CA4_ESSAYS_BATCH_8 || [],
    window.CA4_ESSAYS_BATCH_9 || [],
    window.CA4_ESSAYS_BATCH_10 || [],
    window.CA4_UPDATES_2025_ESSAYS || [],
    window.CA4_ESSAYS_VB2_NEW || [],
    window.CA4_ESSAYS_EXPAND_800 || [],
    window.CA4_OFFICIAL_REF_2026 && window.CA4_OFFICIAL_REF_2026.essay ? [window.CA4_OFFICIAL_REF_2026.essay] : []
  );
  const extraQuestions = [].concat(
    window.CA4_EXTRA_QUESTIONS || [],
    window.CA4_EXTRA_QUESTIONS_2 || [],
    window.CA4_MCQ_BATCH_1 || [],
    window.CA4_MCQ_BATCH_2 || [],
    window.CA4_MCQ_BATCH_3 || [],
    window.CA4_MCQ_BATCH_4 || [],
    window.CA4_TOPIC1_BATCH_1 || [],
    window.CA4_TOPIC1_BATCH_2 || [],
    window.CA4_TOPIC1_BATCH_3 || [],
    window.CA4_TOPIC1_BATCH_4 || [],
    window.CA4_TOPIC1_BATCH_5 || [],
    window.CA4_NB_BATCH_1 || [],
    window.CA4_NB_BATCH_2 || [],
    window.CA4_NB_BATCH_3 || [],
    window.CA4_TH_BATCH_1 || [],
    window.CA4_TH_BATCH_2 || [],
    window.CA4_TH_BATCH_3 || [],
    window.CA4_VD_BATCH_1 || [],
    window.CA4_UPDATES_2025_MCQ || [],
    window.CA4_UPDATES_2025_BATCH_1 || [],
    window.CA4_NQ66_EXTRA_QUESTIONS || [],
    window.CA4_HLU_5CH_EXTRA || [],
    window.CA4_DOCS_2025_2026_EXTRA || [],
    window.CA4_HLU_CH4_EXPAND || [],
    window.CA4_DOCS_2025_EXPAND || [],
    window.CA4_MOD1_EXPAND || []
  );
  const extraGroups = [].concat(
    window.CA4_EXTRA_GROUPS || [],
    window.CA4_EXTRA_GROUPS_2 || [],
    window.CA4_GROUP_BATCH_1 || [],
    window.CA4_GROUP_BATCH_2 || [],
    window.CA4_GROUP_BATCH_3 || [],
    window.CA4_GROUP_BATCH_4 || [],
    window.CA4_GROUP_BATCH_5 || [],
    window.CA4_UPDATES_2025_GROUPS || [],
    window.CA4_UPDATES_2025_GROUPS_2 || [],
    window.CA4_NQ66_EXTRA_GROUPS || [],
    window.CA4_GROUPS_EXPAND_1000 || []
  );
  const extraShort = [].concat(
    window.CA4_EXTRA_SHORT || [],
    window.CA4_EXTRA_SHORT_2 || [],
    window.CA4_SHORT_BATCH_1 || [],
    window.CA4_SHORT_BATCH_2 || [],
    window.CA4_SHORT_BATCH_3 || [],
    window.CA4_SHORT_BATCH_4 || [],
    window.CA4_SHORT_BATCH_5 || [],
    window.CA4_UPDATES_2025_SHORT || [],
    window.CA4_UPDATES_2025_SHORT_2 || [],
    window.CA4_COUNT_SHORT_EXTRA || [],
    window.CA4_COUNT_SHORT_EXPAND || []
  );

  // Deterministic PRNG (Mulberry32)
  function mulberry32(seed) {
    let t = seed >>> 0;
    return function () {
      t += 0x6d2b79f5;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleWithRng(arr, rng) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  const _sampleSwapMap = new Map();

  function sampleWithRng(arr, k, rng) {
    const n = arr.length;
    const count = Math.min(k, n);
    if (count <= 0) return [];
    const swapped = _sampleSwapMap;
    swapped.clear();
    const out = new Array(count);
    for (let i = 0; i < count; i++) {
      const j = i + Math.floor(rng() * (n - i));
      const valJ = swapped.has(j) ? swapped.get(j) : arr[j];
      const valI = swapped.has(i) ? swapped.get(i) : arr[i];
      swapped.set(j, valI);
      out[i] = valJ;
    }
    return out;
  }

  function shuffleOptions(question, rng) {
    if (!question.options || !question.options.length) return Object.assign({}, question);
    const tagged = question.options.map((text, idx) => ({
      text,
      isCorrect: idx === question.answer
    }));
    const shuffled = shuffleWithRng(tagged, rng);
    const newAnswer = shuffled.findIndex((item) => item.isCorrect);
    return Object.assign({}, question, {
      options: shuffled.map((item) => item.text),
      answer: newAnswer
    });
  }

  // Build master pools with explicit unique pool indices
  const essayPool = [];
  const seenEssayTitles = new Set();
  baseExams.forEach((ex) => {
    if (ex.essay && !seenEssayTitles.has(ex.essay.title)) {
      seenEssayTitles.add(ex.essay.title);
      essayPool.push(ex.essay);
    }
  });
  extraEssays.forEach((es) => {
    if (es && es.title && !seenEssayTitles.has(es.title)) {
      seenEssayTitles.add(es.title);
      essayPool.push(es);
    }
  });

  const singlePool = [];
  const groupPool = [];
  const shortPool = [];

  baseExams.forEach((ex) => {
    const groupsByKey = {};
    (ex.questions || []).forEach((q) => {
      if (q.type === 'single') {
        singlePool.push(Object.assign({}, q, { _poolId: singlePool.length }));
      } else if (q.type === 'group') {
        const key = ex.id + '_' + q.groupId;
        if (!groupsByKey[key]) {
          groupsByKey[key] = {
            _poolId: -1,
            groupTitle: q.groupTitle,
            passage: q.passage,
            questions: []
          };
        }
        groupsByKey[key].questions.push(q);
      } else if (q.type === 'short') {
        shortPool.push(Object.assign({}, q, { _poolId: shortPool.length }));
      }
    });
    Object.keys(groupsByKey).forEach((k) => {
      if (groupsByKey[k].questions.length === 3) {
        groupsByKey[k]._poolId = groupPool.length;
        groupPool.push(groupsByKey[k]);
      }
    });
  });

  extraQuestions.forEach((q) => singlePool.push(Object.assign({}, q, { _poolId: singlePool.length })));
  extraGroups.forEach((g) => groupPool.push(Object.assign({}, g, { _poolId: groupPool.length })));
  extraShort.forEach((s) => shortPool.push(Object.assign({}, s, { _poolId: shortPool.length })));

  const singleNhanBiet = singlePool.filter((q) => q.level === 'Nhận biết');
  const singleThongHieu = singlePool.filter((q) => q.level === 'Thông hiểu');
  const singleVanDung = singlePool.filter((q) => q.level === 'Vận dụng');
  const threeQuestionGroups = groupPool.filter((g) => g.questions && g.questions.length === 3);

  // Create deterministic permutation of essays so codes 1..400 cover all 400 essays uniquely
  const essayOrderRng = mulberry32(20260418);
  const restEssayIndices = [];
  for (let idx = 2; idx < essayPool.length; idx++) restEssayIndices.push(idx);
  const shuffledEssayRest = shuffleWithRng(restEssayIndices, essayOrderRng);
  const deterministicEssayOrder = [0, 1].concat(shuffledEssayRest);

  const TOTAL_EXAM_CODES = 800;
  const examIndexList = [];
  const seenSignatures = new Set();

  function selectUniqueSpec(examIdx) {
    let salt = 0;
    while (salt < 100) {
      const seed = examIdx * 2654435761 + 17 + salt * 99991;
      const rng = mulberry32(seed);

      const essayIdx =
        examIdx <= deterministicEssayOrder.length
          ? deterministicEssayOrder[examIdx - 1]
          : deterministicEssayOrder[(examIdx - 1 + salt) % deterministicEssayOrder.length];

      // Exact BCA cognitive distribution for 48 single-choice: 10 Nhận biết + 14 Thông hiểu + 24 Vận dụng
      const nbPicked = sampleWithRng(singleNhanBiet, 10, rng);
      const thPicked = sampleWithRng(singleThongHieu, 14, rng);
      const vdPicked = sampleWithRng(singleVanDung, 24, rng);
      const combinedSingle = shuffleWithRng([].concat(nbPicked, thPicked, vdPicked), rng);

      const pickedGroups = sampleWithRng(threeQuestionGroups, 2, rng);
      const pickedShort = sampleWithRng(shortPool, 6, rng);

      const singleSetKey = combinedSingle
        .map((q) => q._poolId)
        .sort((a, b) => a - b)
        .join(',');
      const groupSetKey = pickedGroups
        .map((g) => g._poolId)
        .sort((a, b) => a - b)
        .join(',');
      const shortSetKey = pickedShort
        .map((s) => s._poolId)
        .sort((a, b) => a - b)
        .join(',');

      const signature = `E${essayIdx}|S:${singleSetKey}|G:${groupSetKey}|T:${shortSetKey}`;
      if (!seenSignatures.has(signature)) {
        seenSignatures.add(signature);
        return {
          seed,
          essayIdx,
          singleIds: combinedSingle.map((q) => q._poolId),
          groupIds: pickedGroups.map((g) => g._poolId),
          shortIds: pickedShort.map((s) => s._poolId),
          signature
        };
      }
      salt++;
    }
    return null;
  }

  for (let i = 1; i <= TOTAL_EXAM_CODES; i++) {
    const padded = String(i).padStart(3, '0');
    const code = 'CA4-' + padded;
    const id = 'exam-' + i;
    const spec = selectUniqueSpec(i);
    const essayItem = essayPool[spec.essayIdx];

    examIndexList.push({
      id,
      index: i,
      code,
      title: `Mã đề ${code} — Tổ hợp CA4 Văn bằng 2 Công an`,
      subtitle: `Phần I (60p): "${essayItem.title}" • Phần II (90p): 60 câu Lý luận NN&PL`,
      essayTitle: essayItem.title,
      spec: spec,
      totalMinutes: 150,
      essayMinutes: 60,
      mcqMinutes: 90,
      essayMaxScore: 30,
      mcqMaxScore: 70,
      difficulty: 'Chuẩn cấu trúc BCA (20% Biết • 30% Hiểu • 50% Vận dụng)'
    });
  }

  const builtExamCache = new Map();

  const _normStrCache = new Map();
  const _nonAsciiRe = /[^\x00-\x7f]/;
  const _accentMarksRe = /[\u0300-\u036f]/g;
  const _nonAlnumRe = /[^a-z0-9]+/g;
  const _optionsSortedKeyCache = typeof WeakMap === 'function' ? new WeakMap() : null;

  function normPromptKey(s) {
    if (!s) return '';
    const str = typeof s === 'string' ? s : String(s);
    const hit = _normStrCache.get(str);
    if (hit !== undefined) return hit;
    const base = _nonAsciiRe.test(str)
      ? str.normalize('NFD').replace(_accentMarksRe, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
      : str;
    const out = base.toLowerCase().replace(_nonAlnumRe, ' ').trim();
    if (_normStrCache.size < 40000) _normStrCache.set(str, out);
    return out;
  }

  function normQuestionFullKey(q) {
    if (!q) return '';
    const p = normPromptKey(q.prompt);
    let tail = '';
    if (q.type === 'short') {
      tail = normPromptKey(q.displayAnswer || '');
    } else if (Array.isArray(q.options)) {
      if (_optionsSortedKeyCache && _optionsSortedKeyCache.has(q.options)) {
        tail = _optionsSortedKeyCache.get(q.options);
      } else {
        const len = q.options.length;
        const normed = new Array(len);
        for (let i = 0; i < len; i++) normed[i] = normPromptKey(q.options[i]);
        normed.sort();
        tail = normed.join('|');
        if (_optionsSortedKeyCache) _optionsSortedKeyCache.set(q.options, tail);
      }
    }
    return p + '||' + tail;
  }

  function countRegexHits(rx, str) {
    if (!str) return 0;
    rx.lastIndex = 0;
    let c = 0;
    while (rx.exec(str) !== null) c++;
    return c;
  }

  // ==================== 5 STRICTLY DISJOINT CORE MODULES (ZERO OVERLAP) ====================
  const DISJOINT_MODULE_DEFS = [
    {
      id: 'mod1',
      shortTitle: 'Chủ đề 1: Nhà nước — Nguồn gốc, kiểu & hình thức',
      title: 'Nguồn gốc, bản chất, đặc trưng, chức năng và kiểu – hình thức Nhà nước',
      desc: 'Học thuyết Mác–Lênin & phi Mác-xít, thuộc tính, đặc trưng, chức năng, kiểu nhà nước lịch sử, hình thức chính thể, cấu trúc lãnh thổ và chế độ chính trị.',
      re: /nguon goc|ban chat.*nha nuoc|dac trung.*nha nuoc|chuc nang.*nha nuoc|kieu nha nuoc|hinh thuc nha nuoc|chinh the|cau truc.*lanh tho|lien bang|don nhat|quan chu|cong hoa|chu no|phong kien|tu san|khe uoc xa hoi|than quyen|gia truong|bao luc|mac lenin|angghen|cong xa nguyen thuy|thi toc|nha nuoc aten|roma|giec manh/g
    },
    {
      id: 'mod2',
      shortTitle: 'Chủ đề 2: Bộ máy NN VN & Pháp quyền XHCN',
      title: 'Bộ máy Nhà nước CHXHCN Việt Nam và nguyên tắc pháp quyền XHCN',
      desc: 'Quốc hội, Chủ tịch nước, Chính phủ (14 Bộ), TAND/VKSND 3 cấp, CQĐP 2 cấp, CAND 3 cấp, NQ 27-NQ/TW, NQ 66-NQ/TW, Hiến pháp sửa đổi 2025 & Đại hội XIV.',
      re: /bo may nha nuoc|quoc hoi|chinh phu|chu tich nuoc|ubnd|hdnd|tand|vksnd|chinh quyen dia phuong|cong an nhan dan|tinh gon|34 tinh|phap quyen|cua nhan dan|cua dan.*do dan|phan cong.*phoi hop.*kiem soat|nq 27|27-nq|nq 66|66-nq|203\/2025|202\/2025|176\/2025|72\/2025|dai hoi xiv|dh xiv|ky nguyen vuon minh|mat tran to quoc|kiem toan|hien phap/g
    },
    {
      id: 'mod3',
      shortTitle: 'Chủ đề 3: Nguồn PL & Hệ thống VBQPPL',
      title: 'Bản chất, thuộc tính, nguồn của pháp luật và hệ thống văn bản quy phạm pháp luật',
      desc: 'Thuộc tính, vai trò, kiểu pháp luật, tập quán pháp, tiền lệ pháp (án lệ), hiệu lực văn bản và Luật Ban hành VBQPPL 64 & 87/2025/QH15 (15 khoản Điều 4).',
      re: /ban chat.*phap luat|thuoc tinh.*phap luat|quy pham pho bien|xac dinh chat che|nguon.*phap luat|hinh thuc.*phap luat|tap quan phap|tien le phap|an le|vbqppl|van ban quy pham|64\/2025|87\/2025|phap lenh|nghi dinh|thong tu|hieu luc.*van ban|he thong phap luat|nganh luat|che dinh luat|chuc nang.*phap luat|kieu phap luat/g
    },
    {
      id: 'mod4',
      shortTitle: 'Chủ đề 4: QPPL, QHPL & Thực hiện – Áp dụng PL',
      title: 'Quy phạm pháp luật, quan hệ pháp luật và thực hiện – áp dụng pháp luật',
      desc: 'Giả định – Quy định – Chế tài; chủ thể – nội dung – khách thể; sự kiện pháp lý; Tuân thủ – Thi hành – Sử dụng – Áp dụng PL; giải thích & tương tự PL.',
      re: /quy pham phap luat|gia dinh|quy dinh|che tai|quan he phap luat|chu the.*quan he|khach the.*quan he|noi dung.*quan he|su kien phap ly|su bien phap ly|hanh vi phap ly|nang luc phap luat|nang luc hanh vi|thuc hien phap luat|tuan thu phap luat|thi hanh phap luat|su dung phap luat|ap dung phap luat|giai thich phap luat|tuong tu phap luat/g
    },
    {
      id: 'mod5',
      shortTitle: 'Chủ đề 5: VPPL, TNPL & Ý thức – Văn hóa PL',
      title: 'Vi phạm pháp luật, trách nhiệm pháp lý và ý thức – văn hóa pháp luật',
      desc: '4 dấu hiệu & 4 yếu tố cấu thành VPPL, các dạng lỗi, 4 loại trách nhiệm pháp lý, tâm lý & hệ tư tưởng pháp luật, văn hóa pháp lý & giáo dục pháp luật.',
      re: /vi pham phap luat|trach nhiem phap ly|cau thanh vi pham|mat khach quan|mat chu quan|loi co y|loi vo y|co y truc tiep|co y gian tiep|vo y do qua tu tin|vo y do cau tha|trach nhiem hanh chinh|trach nhiem hinh su|trach nhiem dan su|trach nhiem ky luat|y thuc phap luat|van hoa phap ly|tam ly phap luat|he tu tuong phap luat|tuyen truyen.*phap luat|giao duc phap luat|tu hinh|blhs|thoi hieu|nang luc trach nhiem/g
    }
  ];

  // Global cross-pool deduplication (singlePool -> groupPool -> shortPool)
  const uniqueFlatAll = [];
  const seenGlobalPrompt = new Set();
  const pushUnique = (q) => {
    const k = normPromptKey(q && q.prompt);
    if (!k || seenGlobalPrompt.has(k)) return false;
    seenGlobalPrompt.add(k);
    uniqueFlatAll.push(q);
    return true;
  };
  singlePool.forEach((q) => pushUnique(Object.assign({}, q, { type: 'single' })));
  groupPool.forEach((g) => {
    (g.questions || []).forEach((gq) => {
      pushUnique(Object.assign({}, gq, { type: 'group', groupTitle: g.groupTitle, passage: g.passage }));
    });
  });
  shortPool.forEach((s) => pushUnique(Object.assign({}, s, { type: 'short' })));

  // Exclusive 1-to-1 assignment into the 5 modules (0% overlap guaranteed)
  const disjointModulesMap = { mod1: [], mod2: [], mod3: [], mod4: [], mod5: [] };
  const unassigned = [];
  uniqueFlatAll.forEach((q) => {
    const pNorm = normPromptKey(q.prompt);
    const eNorm = q.explanation ? normPromptKey(q.explanation) : '';
    const fullNorm = eNorm ? pNorm + ' ' + eNorm : pNorm;
    let bestId = null;
    let bestScore = 0;
    for (let di = 0; di < DISJOINT_MODULE_DEFS.length; di++) {
      const def = DISJOINT_MODULE_DEFS[di];
      let score = countRegexHits(def.re, pNorm) * 4 + countRegexHits(def.re, fullNorm);
      if (q.hluChapter === 'hlu_ch1' && def.id === 'mod1') score += 60;
      else if (q.hluChapter === 'hlu_ch2' && def.id === 'mod2') score += 60;
      else if (q.hluChapter === 'hlu_ch3' && def.id === 'mod3') score += 60;
      else if (q.hluChapter === 'hlu_ch4' && def.id === 'mod4') score += 60;
      else if (q.hluChapter === 'hlu_ch5' && def.id === 'mod5') score += 60;
      if ((q.docTag === 'nq27' || q.docTag === 'dh14' || q.docTag === 'hp_nq66') && def.id === 'mod2') score += 50;
      if (q.docTag === 'vbqppl' && def.id === 'mod3') score += 50;
      if (
        score > bestScore ||
        (score === bestScore && score > 0 && disjointModulesMap[def.id].length < (bestId ? disjointModulesMap[bestId].length : Infinity))
      ) {
        bestScore = score;
        bestId = def.id;
      }
    }
    if (bestId && bestScore > 0) {
      q._moduleId = bestId;
      disjointModulesMap[bestId].push(q);
    } else {
      unassigned.push(q);
    }
  });
  unassigned.forEach((q) => {
    const target =
      q.topic === 'Nhà nước học'
        ? disjointModulesMap.mod1.length <= disjointModulesMap.mod2.length
          ? 'mod1'
          : 'mod2'
        : ['mod3', 'mod4', 'mod5'].sort((a, b) => disjointModulesMap[a].length - disjointModulesMap[b].length)[0];
    q._moduleId = target;
    disjointModulesMap[target].push(q);
  });

  const disjointModulesList = DISJOINT_MODULE_DEFS.map((def) => ({
    id: def.id,
    shortTitle: def.shortTitle,
    title: def.title,
    desc: def.desc,
    items: disjointModulesMap[def.id],
    count: disjointModulesMap[def.id].length
  }));

  // ==================== 8 STRICTLY DISJOINT MERGED TOPICS FOR "LUYỆN TRẮC NGHIỆM" ====================
  // Every single question across ALL 8 topic cards (CA4_OFFICIAL_REF_2026 + entire CA4_MASTER_BANK)
  // appears in EXACTLY ONE topic card — 0% duplicate / overlap guaranteed!
  const topicBuckets = {
    ref2026: [],
    count_short: [],
    docs_2025_2026: [],
    mod1: [],
    mod2: [],
    mod3: [],
    mod4: [],
    mod5: []
  };
  const seenTopicKey = new Set();
  const seenTopicPrompt = new Set();

  // 1) Official Ref 2026 — keep all 60 official items intact (keyed by full question key)
  const ref2026All = (window.CA4_OFFICIAL_REF_2026 && window.CA4_OFFICIAL_REF_2026.questions) || [];
  ref2026All.forEach((q) => {
    const fk = normQuestionFullKey(q);
    if (!fk || seenTopicKey.has(fk)) return;
    seenTopicKey.add(fk);
    // Avoid blocking generic prompts like "Nhận định nào sau đây là đúng?" for full-key checks,
    // while tracking specific prompts (>= 45 chars) to prevent cross-topic repeats.
    const pk = normPromptKey(q.prompt);
    if (pk.length >= 45) seenTopicPrompt.add(pk);
    topicBuckets.ref2026.push(q);
  });

  // 2) Count-short (Dạng đếm số nhận định đúng) — exact 550 items
  shortPool.forEach((q) => {
    if (!/bao nhiêu nhận định|nhận định đúng/i.test(q.prompt || '')) return;
    const item = Object.assign({}, q, { type: 'short' });
    const fk = normQuestionFullKey(item);
    const pk = normPromptKey(item.prompt);
    if (!fk || seenTopicKey.has(fk) || (pk.length >= 45 && seenTopicPrompt.has(pk))) return;
    seenTopicKey.add(fk);
    if (pk.length >= 45) seenTopicPrompt.add(pk);
    topicBuckets.count_short.push(item);
  });

  // 3) Remaining bank items (single -> group -> short), zero overlap with ref2026 & count_short
  const docsRe = /nghi quyet 27|\bnq 27\b|27 nq tw|nghi quyet 66|\bnq 66\b|66 nq tw|dai hoi xiv|\bdh xiv\b|ky nguyen vuon minh|203 2025|202 2025|176 2025|72 2025|64 2025|87 2025|81 2025|82 2025|84 2025|91 2025|116 2025/;
  const ch4ConsciousRe = /y thuc phap luat|van hoa phap ly|tam ly phap luat|he tu tuong phap luat|giao duc phap luat|tuyen truyen/;
  const remTopicItems = [];
  const pushRem = (q) => {
    const fk = normQuestionFullKey(q);
    if (!fk || seenTopicKey.has(fk)) return;
    seenTopicKey.add(fk);
    remTopicItems.push(q);
  };
  singlePool.forEach((q) => pushRem(Object.assign({}, q, { type: 'single' })));
  groupPool.forEach((g) => {
    (g.questions || []).forEach((gq) => {
      pushRem(Object.assign({}, gq, { type: 'group', groupTitle: g.groupTitle, passage: g.passage }));
    });
  });
  shortPool.forEach((s) => pushRem(Object.assign({}, s, { type: 'short' })));

  const topicLeftover = [];
  remTopicItems.forEach((q) => {
    const pNorm = normPromptKey(q.prompt);
    const eNorm = q.explanation ? normPromptKey(q.explanation) : '';
    const fNorm = eNorm ? pNorm + ' ' + eNorm : pNorm;
    const hay = q.passage ? fNorm + ' ' + normPromptKey(q.passage) : fNorm;
    // Keep hlu_ch4 items cleanly in mod4 (thực hiện/áp dụng PL) or mod5 (ý thức/văn hóa PL)
    if (q.hluChapter === 'hlu_ch4') {
      if (ch4ConsciousRe.test(hay)) topicBuckets.mod5.push(q);
      else topicBuckets.mod4.push(q);
      return;
    }
    if (q.docTag || q.is2025Update || docsRe.test(hay)) {
      topicBuckets.docs_2025_2026.push(q);
      return;
    }
    let bestId = null;
    let bestScore = 0;
    for (let di = 0; di < DISJOINT_MODULE_DEFS.length; di++) {
      const def = DISJOINT_MODULE_DEFS[di];
      let score = countRegexHits(def.re, pNorm) * 4 + countRegexHits(def.re, fNorm);
      if (q.hluChapter === 'hlu_ch1' && def.id === 'mod1') score += 60;
      else if (q.hluChapter === 'hlu_ch2' && def.id === 'mod2') score += 60;
      else if (q.hluChapter === 'hlu_ch3' && def.id === 'mod3') score += 60;
      else if (q.hluChapter === 'hlu_ch5' && def.id === 'mod5') score += 60;
      if (
        score > bestScore ||
        (score === bestScore && score > 0 && topicBuckets[def.id].length < (bestId ? topicBuckets[bestId].length : Infinity))
      ) {
        bestScore = score;
        bestId = def.id;
      }
    }
    if (bestId && bestScore > 0) topicBuckets[bestId].push(q);
    else topicLeftover.push(q);
  });

  topicLeftover.forEach((q) => {
    const target =
      q.topic === 'Nhà nước học'
        ? topicBuckets.mod1.length <= topicBuckets.mod2.length
          ? 'mod1'
          : 'mod2'
        : ['mod3', 'mod4', 'mod5'].sort((a, b) => topicBuckets[a].length - topicBuckets[b].length)[0];
    topicBuckets[target].push(q);
  });

  const disjointTopicsList = [
    {
      id: 'ref2026',
      title: 'Chuyên đề 0: Đề Tham Khảo Chính Thức BCA 6/2026',
      desc: 'Trọn bộ 60 câu nguyên văn Đề tham khảo Văn bằng 2 CAND tháng 6/2026 (Hiến pháp sửa đổi 2025, NQ 66-NQ/TW, 2 chùm tình huống & câu trả lời ngắn). Không trùng với các chuyên đề khác.',
      items: topicBuckets.ref2026,
      count: topicBuckets.ref2026.length,
      highlight: true,
      badgeText: 'CHUẨN ĐỀ 6/2026 • 0% TRÙNG'
    },
    {
      id: 'count_short',
      title: 'Chuyên đề 1: Dạng Đếm Số Nhận Định Đúng (Trả lời ngắn mới 6/2026)',
      desc: 'Gộp toàn bộ câu hỏi dạng đọc 5 mệnh đề pháp lý để đếm chính xác số nhận định đúng (tách riêng khỏi các chuyên đề khác — 0% trùng lặp).',
      items: topicBuckets.count_short,
      count: topicBuckets.count_short.length,
      highlight: true,
      badgeText: `${topicBuckets.count_short.length} CÂU ĐẾM ĐÚNG • 0% TRÙNG`
    },
    {
      id: 'docs_2025_2026',
      title: 'Chuyên đề 2: Trọng tâm Văn kiện & Cập nhật Pháp luật 2025–2026',
      desc: 'Gộp duy nhất toàn bộ câu cập nhật 2025–2026, Hiến pháp 2013 (NQ 203/2025), Luật VBQPPL 64 & 87/2025, NQ 27-NQ/TW, NQ 66-NQ/TW, Đại hội XIV, 34 tỉnh/TP (NQ 202), Chính phủ 14 Bộ (NQ 176), CQĐP 2 cấp, CAND 3 cấp, BLHS 2025, Luật DLCN 91/2025 & ANM 116/2025.',
      items: topicBuckets.docs_2025_2026,
      count: topicBuckets.docs_2025_2026.length,
      highlight: true,
      badgeText: 'ĐÃ GỘP VĂN KIỆN • 0% TRÙNG'
    },
    {
      id: 'mod1',
      title: 'Chuyên đề 3: Nguồn gốc, bản chất, đặc trưng, chức năng & kiểu – hình thức Nhà nước',
      desc: 'Gộp ĐH Luật HN Ch.1 + Lý luận Nhà nước tương ứng: học thuyết Mác–Lênin & phi Mác-xít, thuộc tính, chức năng, kiểu nhà nước, chính thể, cấu trúc lãnh thổ & chế độ chính trị.',
      items: topicBuckets.mod1,
      count: topicBuckets.mod1.length,
      badgeText: 'CHỦ ĐỀ 1 • 0% TRÙNG'
    },
    {
      id: 'mod2',
      title: 'Chuyên đề 4: Bộ máy Nhà nước CHXHCN Việt Nam & Nguyên tắc pháp quyền XHCN',
      desc: 'Gộp ĐH Luật HN Ch.2 + phần Bộ máy NN nền tảng: Quốc hội, Chủ tịch nước, Chính phủ, TAND/VKSND, HĐND/UBND, MTTQ Việt Nam và nguyên tắc quyền lực thống nhất.',
      items: topicBuckets.mod2,
      count: topicBuckets.mod2.length,
      badgeText: 'CHỦ ĐỀ 2 • 0% TRÙNG'
    },
    {
      id: 'mod3',
      title: 'Chuyên đề 5: Bản chất, thuộc tính, nguồn PL & Hệ thống văn bản QPPL',
      desc: 'Gộp ĐH Luật HN Ch.3 + phần Pháp luật cơ bản: thuộc tính, vai trò, kiểu pháp luật, tập quán pháp, tiền lệ pháp (án lệ), hiệu lực văn bản & cấu trúc hệ thống pháp luật.',
      items: topicBuckets.mod3,
      count: topicBuckets.mod3.length,
      badgeText: 'CHỦ ĐỀ 3 • 0% TRÙNG'
    },
    {
      id: 'mod4',
      title: 'Chuyên đề 6: Quy phạm PL, Quan hệ PL & Thực hiện – Áp dụng PL',
      desc: 'Gộp ĐH Luật HN Ch.4 (thực hiện/áp dụng PL) + QPPL & QHPL: Giả định–Quy định–Chế tài, Chủ thể–Nội dung–Khách thể, sự kiện pháp lý, Tuân thủ–Thi hành–Sử dụng–Áp dụng, giải thích & tương tự PL.',
      items: topicBuckets.mod4,
      count: topicBuckets.mod4.length,
      badgeText: 'CHỦ ĐỀ 4 • 0% TRÙNG'
    },
    {
      id: 'mod5',
      title: 'Chuyên đề 7: Vi phạm PL, Trách nhiệm pháp lý & Ý thức – Văn hóa PL',
      desc: 'Gộp ĐH Luật HN Ch.5 + phần Ý thức & Văn hóa pháp lý (Ch.4): 4 dấu hiệu & cấu thành VPPL, các dạng lỗi, 4 loại trách nhiệm pháp lý, tâm lý & hệ tư tưởng pháp luật.',
      items: topicBuckets.mod5,
      count: topicBuckets.mod5.length,
      badgeText: 'CHỦ ĐỀ 5 • 0% TRÙNG'
    }
  ];

  // ==================== STRICTLY DISJOINT 60-Q EXAMS (Đề 6/2026 + CA4-NT-01..59 = 60 đề 0% trùng) ====================
  // Every single question and essay across Đề tham khảo BCA 6/2026 + all CA4-NT exams appears AT MOST ONCE!
  const ref2026Obj = window.CA4_OFFICIAL_REF_2026 || null;
  const ref2026FullKeys = new Set();
  const ref2026LongPrompts = new Set();
  if (ref2026Obj && Array.isArray(ref2026Obj.questions)) {
    ref2026Obj.questions.forEach((rq) => {
      ref2026FullKeys.add(normQuestionFullKey(rq));
      const rp = normPromptKey(rq.prompt);
      if (rp.length >= 45) ref2026LongPrompts.add(rp);
    });
  }
  const ref2026EssayKey =
    ref2026Obj && ref2026Obj.essay && ref2026Obj.essay.title
      ? normPromptKey(ref2026Obj.essay.title)
      : '';
  const disjointEssayIndices = deterministicEssayOrder.filter((eIdx) => {
    if (!ref2026EssayKey) return true;
    const e = essayPool[eIdx];
    return e && normPromptKey(e.title) !== ref2026EssayKey;
  });
  const isOverlappingRef2026 = (q) => {
    if (!q) return false;
    if (ref2026FullKeys.has(normQuestionFullKey(q))) return true;
    const pk = normPromptKey(q.prompt);
    return pk.length >= 45 && ref2026LongPrompts.has(pk);
  };

  const djRng = mulberry32(20261229);

  // Interleave by difficulty so all disjoint exams get a balanced NB/TH/VD mix with 0 repeats
  const allSingleBuckets = shuffleWithRng(singlePool, djRng).filter(
    (q) => Boolean(normPromptKey(q.prompt)) && !isOverlappingRef2026(q)
  );
  const uniqueNb = [];
  const uniqueTh = [];
  const uniqueVd = [];
  const seenDjSingle = new Set();
  allSingleBuckets.forEach((q) => {
    const k = normPromptKey(q.prompt);
    if (!k || seenDjSingle.has(k)) return;
    seenDjSingle.add(k);
    if (q.level === 'Nhận biết') uniqueNb.push(q);
    else if (q.level === 'Thông hiểu') uniqueTh.push(q);
    else uniqueVd.push(q);
  });
  const orderedSingleStream = [].concat(uniqueNb, uniqueTh, uniqueVd);

  const uniqueThreeGroups = [];
  const seenDjGroupPrompt = new Set(seenDjSingle);
  shuffleWithRng(threeQuestionGroups, djRng).forEach((g) => {
    const qs = g.questions || [];
    if (qs.length !== 3) return;
    if (qs.some((q) => isOverlappingRef2026(q))) return;
    const keys = qs.map((q) => normPromptKey(q.prompt));
    if (keys.some((k) => !k || seenDjGroupPrompt.has(k))) return;
    keys.forEach((k) => seenDjGroupPrompt.add(k));
    uniqueThreeGroups.push(g);
  });

  const uniqueShortStream = [];
  const seenDjShort = new Set(seenDjGroupPrompt);
  shuffleWithRng(shortPool, djRng).forEach((s) => {
    if (isOverlappingRef2026(s)) return;
    const k = normPromptKey(s.prompt);
    if (!k || seenDjShort.has(k)) return;
    seenDjShort.add(k);
    uniqueShortStream.push(s);
  });

  const MAX_DISJOINT_EXAMS = Math.min(
    100,
    Math.floor(orderedSingleStream.length / 48),
    Math.floor(uniqueThreeGroups.length / 2),
    Math.floor(uniqueShortStream.length / 6)
  );
  const disjointTotalWithRef = (ref2026Obj ? 1 : 0) + MAX_DISJOINT_EXAMS;

  // Distribute NB/TH/VD round-robin across MAX_DISJOINT_EXAMS buckets
  const singleBuckets = Array.from({ length: MAX_DISJOINT_EXAMS }, () => []);
  let bIdx = 0;
  for (let i = 0; i < MAX_DISJOINT_EXAMS * 48; i++) {
    singleBuckets[bIdx % MAX_DISJOINT_EXAMS].push(orderedSingleStream[i]);
    bIdx++;
  }

  const disjointExamsIndex = [];
  const disjointBuiltCache = new Map();
  for (let i = 0; i < MAX_DISJOINT_EXAMS; i++) {
    const num = i + 1;
    const code = 'CA4-NT-' + String(num).padStart(2, '0');
    const id = 'disjoint-' + num;
    const essayPoolOrder = disjointEssayIndices.length ? disjointEssayIndices : deterministicEssayOrder;
    const essayIdx = essayPoolOrder[(i + 1) % essayPoolOrder.length];
    const essay = essayPool[essayIdx] || essayPool[0];
    disjointExamsIndex.push({
      id,
      index: num,
      code,
      isDisjoint: true,
      title: `Bộ đề không trùng ${code} — 60 câu độc lập`,
      subtitle: `0% trùng câu với ${disjointTotalWithRef - 1} đề còn lại • Phần I: "${essay.title}"`,
      essayTitle: essay.title,
      essayIdx,
      singleItems: singleBuckets[i],
      groupPair: [uniqueThreeGroups[i * 2], uniqueThreeGroups[i * 2 + 1]],
      shortItems: uniqueShortStream.slice(i * 6, i * 6 + 6),
      totalMinutes: 150,
      essayMinutes: 60,
      mcqMinutes: 90,
      essayMaxScore: 30,
      mcqMaxScore: 70
    });
  }

  function buildDisjointExam(num) {
    if (num < 1 || num > MAX_DISJOINT_EXAMS || isNaN(num)) return null;
    if (disjointBuiltCache.has(num)) return disjointBuiltCache.get(num);
    const meta = disjointExamsIndex[num - 1];
    const rng = mulberry32(20261229 + num * 4999);
    const essay = essayPool[meta.essayIdx] || essayPool[0];
    const questions = [];
    shuffleWithRng(meta.singleItems, rng).forEach((sq, idx) => {
      const cloned = shuffleOptions(sq, rng);
      cloned.id = idx + 1;
      cloned.type = 'single';
      questions.push(cloned);
    });
    let qCounter = 49;
    meta.groupPair.forEach((grp, gIdx) => {
      if (!grp) return;
      const gTag = 'G' + (gIdx + 1);
      grp.questions.forEach((gq) => {
        const cloned = shuffleOptions(gq, rng);
        cloned.id = qCounter++;
        cloned.type = 'group';
        cloned.groupId = gTag;
        cloned.groupTitle = `Nhóm ngữ liệu ${gIdx + 1} (Câu ${gIdx === 0 ? '49 – 51' : '52 – 54'})`;
        cloned.passage = grp.passage;
        questions.push(cloned);
      });
    });
    meta.shortItems.forEach((sh, sIdx) => {
      const cloned = Object.assign({}, sh);
      cloned.id = 55 + sIdx;
      cloned.type = 'short';
      questions.push(cloned);
    });
    const built = {
      id: meta.id,
      index: meta.index,
      code: meta.code,
      isDisjoint: true,
      title: meta.title,
      subtitle: meta.subtitle,
      totalMinutes: 150,
      essayMinutes: 60,
      mcqMinutes: 90,
      essayMaxScore: 30,
      mcqMaxScore: 70,
      difficulty: `Bộ ${disjointTotalWithRef} đề 0% trùng lặp toàn hệ thống`,
      essay,
      questions
    };
    disjointBuiltCache.set(num, built);
    return built;
  }

  function buildExamById(examIdOrIndex) {
    if (examIdOrIndex === 'exam-ref-2026' && window.CA4_OFFICIAL_REF_2026) {
      return window.CA4_OFFICIAL_REF_2026;
    }
    if (typeof examIdOrIndex === 'string') {
      const djMatch = examIdOrIndex.match(/^disjoint-(\d+)$/i) || examIdOrIndex.match(/^CA4-NT-(\d+)$/i);
      if (djMatch) {
        return buildDisjointExam(parseInt(djMatch[1], 10));
      }
    }
    let idxNum = 1;
    if (typeof examIdOrIndex === 'number') {
      idxNum = examIdOrIndex;
    } else if (typeof examIdOrIndex === 'string') {
      // Fix bug: match trailing digits so 'CA4-002' returns exam 2 (not 4 from 'CA4')
      const m = examIdOrIndex.match(/(?:exam-|ca4-)?(\d+)$/i) || examIdOrIndex.match(/(\d+)$/);
      if (m) idxNum = parseInt(m[1], 10);
    }
    if (idxNum < 1 || idxNum > TOTAL_EXAM_CODES || isNaN(idxNum)) idxNum = 1;
    if (builtExamCache.has(idxNum)) return builtExamCache.get(idxNum);

    const meta = examIndexList[idxNum - 1];

    // Keep Mã đề CA4-001 and CA4-002 anchored to handcrafted baseExams[0] & [1]
    if (idxNum === 1 && baseExams[0]) {
      const built1 = Object.assign({}, baseExams[0], {
        id: meta.id,
        index: meta.index,
        code: meta.code,
        title: meta.title,
        subtitle: meta.subtitle,
        essayMinutes: 60,
        mcqMinutes: 90
      });
      builtExamCache.set(idxNum, built1);
      return built1;
    }
    if (idxNum === 2 && baseExams[1]) {
      const built2 = Object.assign({}, baseExams[1], {
        id: meta.id,
        index: meta.index,
        code: meta.code,
        title: meta.title,
        subtitle: meta.subtitle,
        essayMinutes: 60,
        mcqMinutes: 90
      });
      builtExamCache.set(idxNum, built2);
      return built2;
    }

    const spec = meta.spec;
    const rng = mulberry32(spec.seed + 7919);
    const essay = essayPool[spec.essayIdx];

    const questions = [];
    spec.singleIds.forEach((poolId, idx) => {
      const cloned = shuffleOptions(singlePool[poolId], rng);
      cloned.id = idx + 1;
      cloned.type = 'single';
      questions.push(cloned);
    });

    let qCounter = 49;
    spec.groupIds.forEach((gPoolId, gIdx) => {
      const grp = groupPool[gPoolId];
      const gTag = 'G' + (gIdx + 1);
      grp.questions.forEach((gq) => {
        const cloned = shuffleOptions(gq, rng);
        cloned.id = qCounter++;
        cloned.type = 'group';
        cloned.groupId = gTag;
        cloned.groupTitle = `Nhóm ngữ liệu ${gIdx + 1} (Câu ${gIdx === 0 ? '49 – 51' : '52 – 54'})`;
        cloned.passage = grp.passage;
        questions.push(cloned);
      });
    });

    spec.shortIds.forEach((sPoolId, sIdx) => {
      const cloned = Object.assign({}, shortPool[sPoolId]);
      cloned.id = 55 + sIdx;
      cloned.type = 'short';
      questions.push(cloned);
    });

    const built = {
      id: meta.id,
      index: meta.index,
      code: meta.code,
      title: meta.title,
      subtitle: meta.subtitle,
      totalMinutes: 150,
      essayMinutes: 60,
      mcqMinutes: 90,
      essayMaxScore: 30,
      mcqMaxScore: 70,
      difficulty: meta.difficulty,
      essay: essay,
      questions: questions
    };
    builtExamCache.set(idxNum, built);
    return built;
  }

  const updated2025Count =
    singlePool.filter((q) => q.is2025Update).length +
    groupPool.reduce((sum, g) => sum + ((g.is2025Update && g.questions && g.questions.length) || 0), 0) +
    shortPool.filter((q) => q.is2025Update).length;

  // ==================== 3 STRICTLY DISJOINT BCA EXAM FORMATS (LUYỆN TRẮC NGHIỆM) ====================
  // Dạng thức 1 (Câu 1–48): 4-choice MCQ | Dạng thức 2 (Câu 49–54): 2 groups x 3 | Dạng thức 3 (Câu 55–60): Short answer
  const formatSingleItems = [];
  const formatGroupItems = [];
  const formatShortItems = [];
  const seenFormatKey = new Set();

  const pushFormatItem = (bucket, q, forcedType) => {
    if (!q || !q.prompt) return;
    const item = Object.assign({}, q, { type: forcedType });
    const fk = normQuestionFullKey(item);
    if (!fk || seenFormatKey.has(fk)) return;
    seenFormatKey.add(fk);
    bucket.push(item);
  };

  ref2026All.forEach((q) => {
    if (q.type === 'group') pushFormatItem(formatGroupItems, q, 'group');
    else if (q.type === 'short') pushFormatItem(formatShortItems, q, 'short');
    else pushFormatItem(formatSingleItems, q, 'single');
  });

  singlePool.forEach((q) => pushFormatItem(formatSingleItems, q, 'single'));
  let formatGroupCount = ref2026All.some((q) => q.type === 'group') ? 2 : 0;
  groupPool.forEach((g) => {
    const gQs = g.questions || [];
    if (!gQs.length) return;
    const before = formatGroupItems.length;
    gQs.forEach((gq) => {
      pushFormatItem(
        formatGroupItems,
        Object.assign({}, gq, { groupTitle: g.groupTitle || `Nhóm ngữ liệu`, passage: g.passage }),
        'group'
      );
    });
    if (formatGroupItems.length > before) formatGroupCount++;
  });
  shortPool.forEach((s) => pushFormatItem(formatShortItems, s, 'short'));

  const formatTopicsList = [
    {
      id: 'format_single',
      formatNum: 1,
      quickCount: 48,
      quickLabel: '⚡ Luyện 1 lượt 48 câu (Câu 1–48)',
      title: 'Dạng thức 1 (Câu 1 – 48): Trắc nghiệm 4 lựa chọn (A, B, C, D)',
      desc: '',
      items: formatSingleItems,
      count: formatSingleItems.length,
      highlight: false,
      badgeText: 'DẠNG THỨC 1 • CÂU 1 – 48'
    },
    {
      id: 'format_group',
      formatNum: 2,
      quickCount: 6,
      groupCount: formatGroupCount,
      quickLabel: '⚡ Luyện 1 lượt 2 nhóm = 6 câu (Câu 49–54)',
      title: 'Dạng thức 2 (Câu 49 – 54): Nhóm câu hỏi theo ngữ liệu / tình huống pháp lý',
      desc: '',
      items: formatGroupItems,
      count: formatGroupItems.length,
      highlight: true,
      badgeText: 'DẠNG THỨC 2 • CÂU 49 – 54'
    },
    {
      id: 'format_short',
      formatNum: 3,
      quickCount: 6,
      quickLabel: '⚡ Luyện 1 lượt 6 câu ngắn (Câu 55–60)',
      title: 'Dạng thức 3 (Câu 55 – 60): Trắc nghiệm trả lời ngắn',
      desc: '',
      items: formatShortItems,
      count: formatShortItems.length,
      highlight: true,
      badgeText: 'DẠNG THỨC 3 • CÂU 55 – 60'
    }
  ];

  // ==================== DYNAMIC PER-LAUNCH RANDOM EXAM GENERATOR (60 FIXED SLOTS) ====================
  // Combines entire CA4_OFFICIAL_REF_2026 + CA4_MASTER_BANK (deduped) so EVERY click into any of
  // the 60 fixed exam slots rolls a brand-new 60-Q + 1-essay exam matching exact BCA matrix:
  // 48 single (10 Nhận biết + 14 Thông hiểu + 24 Vận dụng) + 2x3 groups (6 Qs) + 6 short + 1 essay.
  // Reproducible deterministically via (slotId, { seed, essayIdx, ignoreUnseen: true }) for history/drafts.
  const randSingleNb = [];
  const randSingleTh = [];
  const randSingleVd = [];
  const randGroups = [];
  const randShort = [];
  const seenRandFullKey = new Set();

  const pushRandItem = (bucket, q, forcedType) => {
    if (!q || !q.prompt) return false;
    const item = Object.assign({}, q, { type: forcedType });
    const fk = normQuestionFullKey(item);
    if (!fk || seenRandFullKey.has(fk)) return false;
    seenRandFullKey.add(fk);
    bucket.push(item);
    return true;
  };

  const routeRandSingle = (q) => {
    const lv = q && q.level;
    if (lv === 'Nhận biết') return pushRandItem(randSingleNb, q, 'single');
    if (lv === 'Thông hiểu') return pushRandItem(randSingleTh, q, 'single');
    return pushRandItem(randSingleVd, q, 'single');
  };

  // Seed official reference 2026 questions first
  const ref2026GroupsMap = {};
  ref2026All.forEach((q) => {
    if (!q) return;
    if (q.type === 'group') {
      const gk = q.groupId || 'G1';
      if (!ref2026GroupsMap[gk]) {
        ref2026GroupsMap[gk] = {
          groupTitle: q.groupTitle || `Nhóm ngữ liệu`,
          passage: q.passage || '',
          questions: []
        };
      }
      ref2026GroupsMap[gk].questions.push(q);
    } else if (q.type === 'short') {
      pushRandItem(randShort, q, 'short');
    } else {
      routeRandSingle(q);
    }
  });
  Object.keys(ref2026GroupsMap).forEach((gk) => {
    const grp = ref2026GroupsMap[gk];
    if (grp.questions.length === 3) {
      grp.questions.forEach((gq) => seenRandFullKey.add(normQuestionFullKey(Object.assign({}, gq, { type: 'group' }))));
      randGroups.push(grp);
    }
  });

  singlePool.forEach(routeRandSingle);
  groupPool.forEach((g) => {
    const gQs = (g && g.questions) || [];
    if (gQs.length !== 3) return;
    const fks = gQs.map((gq) => normQuestionFullKey(Object.assign({}, gq, { type: 'group' })));
    if (fks.some((fk) => !fk || seenRandFullKey.has(fk))) return;
    fks.forEach((fk) => seenRandFullKey.add(fk));
    randGroups.push({
      groupTitle: g.groupTitle || 'Nhóm ngữ liệu',
      passage: g.passage || '',
      questions: gQs.slice()
    });
  });
  shortPool.forEach((s) => pushRandItem(randShort, s, 'short'));

  function makeFreshAttemptSeed() {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      const val = (buf[0] ^ (Date.now() & 0x7fffffff)) & 0x7fffffff;
      return val > 0 ? val : 1;
    }
    const val = Math.floor((Date.now() * 1103515245 + Math.random() * 0x7fffffff) % 0x7fffffff);
    return val > 0 ? val : 1;
  }

  function formatAttemptCode(seed) {
    return (Math.abs(Number(seed) || 0) >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(-6);
  }

  function pickUniqueBatch(pool, count, rng, seenFull, seenPrompt, preferUnseenSet) {
    const hasUnseen = Boolean(preferUnseenSet && preferUnseenSet.size > 0);
    const unseen = [];
    const seen = [];
    for (let i = 0; i < pool.length; i++) {
      const q = pool[i];
      if (!q) continue;
      if (hasUnseen && preferUnseenSet.has(normPromptKey(q.prompt))) seen.push(q);
      else unseen.push(q);
    }
    const ordered = hasUnseen ? shuffleWithRng(unseen, rng).concat(shuffleWithRng(seen, rng)) : shuffleWithRng(pool, rng);
    const picked = [];
    // Pass 1: strictly avoid duplicate full keys AND duplicate long prompts (>= 30 chars)
    for (let i = 0; i < ordered.length && picked.length < count; i++) {
      const q = ordered[i];
      const fk = normQuestionFullKey(q);
      const pk = normPromptKey(q.prompt);
      if (!fk || seenFull.has(fk)) continue;
      if (pk.length >= 30 && seenPrompt.has(pk)) continue;
      seenFull.add(fk);
      if (pk.length >= 30) seenPrompt.add(pk);
      picked.push(q);
    }
    // Pass 2 fallback (only if needed): allow same short generic prompt as long as full key is unique
    if (picked.length < count) {
      for (let i = 0; i < ordered.length && picked.length < count; i++) {
        const q = ordered[i];
        const fk = normQuestionFullKey(q);
        if (!fk || seenFull.has(fk)) continue;
        seenFull.add(fk);
        picked.push(q);
      }
    }
    return picked;
  }

  function resolveFixedSlotMeta(slotIdOrMeta) {
    if (slotIdOrMeta && typeof slotIdOrMeta === 'object' && slotIdOrMeta.id) {
      return {
        id: slotIdOrMeta.id,
        code: slotIdOrMeta.code || 'CA4',
        slotNumber: slotIdOrMeta.slotNumber || (slotIdOrMeta.id === 'exam-ref-2026' ? 1 : (slotIdOrMeta.index || 0) + 1),
        title: slotIdOrMeta.title || `Mã đề ${slotIdOrMeta.code || 'CA4'}`
      };
    }
    const raw = String(slotIdOrMeta || 'exam-ref-2026');
    if (raw === 'exam-ref-2026' || raw === 'ref2026') {
      return {
        id: 'exam-ref-2026',
        code: 'ĐỀ 6/2026',
        slotNumber: 1,
        title: (ref2026Obj && ref2026Obj.title) || 'Đề Tham Khảo Chính Thức BCA 6/2026'
      };
    }
    const djMatch = raw.match(/^disjoint-(\d+)$/i) || raw.match(/^CA4-NT-(\d+)$/i);
    if (djMatch) {
      const num = parseInt(djMatch[1], 10);
      const found = disjointExamsIndex[num - 1];
      if (found) {
        return {
          id: found.id,
          code: found.code,
          slotNumber: num + 1,
          title: `Bộ đề ${found.code} — 60 câu ngẫu nhiên chuẩn BCA`
        };
      }
    }
    const exMatch = raw.match(/^exam-(\d+)$/i);
    if (exMatch) {
      const num = parseInt(exMatch[1], 10);
      const found = examIndexList[num - 1];
      if (found) {
        return {
          id: found.id,
          code: found.code,
          slotNumber: num,
          title: found.title
        };
      }
    }
    return {
      id: 'disjoint-1',
      code: 'CA4-NT-01',
      slotNumber: 2,
      title: 'Bộ đề CA4-NT-01 — 60 câu ngẫu nhiên chuẩn BCA'
    };
  }

  function generateRandomCA4Exam(slotIdOrMeta, opts) {
    const options = opts && typeof opts === 'object' ? opts : {};
    const slot = resolveFixedSlotMeta(slotIdOrMeta);

    // Optional verbatim official reference exam 6/2026
    if (slot.id === 'exam-ref-2026' && options.forceOriginal && ref2026Obj) {
      return ref2026Obj;
    }

    const rawSeed = Number(options.seed);
    const seed = Number.isFinite(rawSeed) && rawSeed > 0 ? Math.floor(rawSeed) & 0x7fffffff : makeFreshAttemptSeed();
    const attemptCode = formatAttemptCode(seed);
    const rng = mulberry32(seed);

    const preferUnseenPrompts =
      !options.ignoreUnseen && options.preferUnseenPrompts instanceof Set ? options.preferUnseenPrompts : null;
    const preferUnseenEssays =
      !options.ignoreUnseen && options.preferUnseenEssays instanceof Set ? options.preferUnseenEssays : null;

    // 1) Pick essay from all 800 unique essays using an independent RNG stream
    // so passing options.essayIdx on replay NEVER shifts the question PRNG sequence!
    const essayRng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
    let essayIdx = -1;
    if (typeof options.essayIdx === 'number' && options.essayIdx >= 0 && options.essayIdx < essayPool.length) {
      essayIdx = options.essayIdx;
    } else if (essayPool.length > 0) {
      if (preferUnseenEssays && preferUnseenEssays.size > 0 && preferUnseenEssays.size < essayPool.length) {
        const unseenEssays = [];
        for (let i = 0; i < essayPool.length; i++) {
          if (!preferUnseenEssays.has(i)) unseenEssays.push(i);
        }
        essayIdx = unseenEssays.length
          ? unseenEssays[Math.floor(essayRng() * unseenEssays.length)]
          : Math.floor(essayRng() * essayPool.length);
      } else {
        essayIdx = Math.floor(essayRng() * essayPool.length);
      }
    }
    const essay = essayPool[essayIdx >= 0 ? essayIdx : 0] || (ref2026Obj && ref2026Obj.essay);

    // 2) Pick 48 single (10 NB + 14 TH + 24 VD) with 0 duplicates
    const seenFull = new Set();
    const seenPrompt = new Set();
    const nbPicked = pickUniqueBatch(randSingleNb, 10, rng, seenFull, seenPrompt, preferUnseenPrompts);
    const thPicked = pickUniqueBatch(randSingleTh, 14, rng, seenFull, seenPrompt, preferUnseenPrompts);
    const vdPicked = pickUniqueBatch(randSingleVd, 24, rng, seenFull, seenPrompt, preferUnseenPrompts);
    const singleCombined = shuffleWithRng([].concat(nbPicked, thPicked, vdPicked), rng);

    // 3) Pick 2 unique 3-Q scenario groups (Q49-54) with 0 duplicates
    const hasUnseenPrompts = Boolean(preferUnseenPrompts && preferUnseenPrompts.size > 0);
    const groupOrder = hasUnseenPrompts
      ? shuffleWithRng(
          randGroups.filter((g) => g.questions.some((q) => !preferUnseenPrompts.has(normPromptKey(q.prompt)))),
          rng
        ).concat(
          shuffleWithRng(
            randGroups.filter((g) => g.questions.every((q) => preferUnseenPrompts.has(normPromptKey(q.prompt)))),
            rng
          )
        )
      : shuffleWithRng(randGroups, rng);
    const pickedGroups = [];
    for (let i = 0; i < groupOrder.length && pickedGroups.length < 2; i++) {
      const grp = groupOrder[i];
      const fks = grp.questions.map((gq) => normQuestionFullKey(Object.assign({}, gq, { type: 'group' })));
      const pks = grp.questions.map((gq) => normPromptKey(gq.prompt));
      if (fks.some((fk) => !fk || seenFull.has(fk))) continue;
      if (pks.some((pk) => pk.length >= 30 && seenPrompt.has(pk))) continue;
      fks.forEach((fk) => seenFull.add(fk));
      pks.forEach((pk) => {
        if (pk.length >= 30) seenPrompt.add(pk);
      });
      pickedGroups.push(grp);
    }

    // 4) Pick 6 unique short-answer questions (Q55-60)
    const pickedShort = pickUniqueBatch(randShort, 6, rng, seenFull, seenPrompt, preferUnseenPrompts);

    const questions = [];
    singleCombined.forEach((sq, idx) => {
      const cloned = shuffleOptions(sq, rng);
      cloned.id = idx + 1;
      cloned.type = 'single';
      questions.push(cloned);
    });

    let qCounter = 49;
    pickedGroups.forEach((grp, gIdx) => {
      const gTag = 'G' + (gIdx + 1);
      grp.questions.forEach((gq) => {
        const cloned = shuffleOptions(gq, rng);
        cloned.id = qCounter++;
        cloned.type = 'group';
        cloned.groupId = gTag;
        cloned.groupTitle = `Nhóm ngữ liệu ${gIdx + 1} (Câu ${gIdx === 0 ? '49 – 51' : '52 – 54'})`;
        cloned.passage = grp.passage;
        questions.push(cloned);
      });
    });

    pickedShort.forEach((sh, sIdx) => {
      const cloned = Object.assign({}, sh);
      cloned.id = 55 + sIdx;
      cloned.type = 'short';
      questions.push(cloned);
    });

    return {
      id: slot.id,
      code: slot.code,
      slotNumber: slot.slotNumber,
      isDynamicSlot: true,
      attemptSeed: seed,
      attemptCode,
      essayIdx: essayIdx >= 0 ? essayIdx : 0,
      title: `${slot.code} — Phiên ngẫu nhiên #${attemptCode}`,
      subtitle: `Tạo ngẫu nhiên từ ${randSingleNb.length + randSingleTh.length + randSingleVd.length + randGroups.length * 3 + randShort.length} câu TN & ${essayPool.length} đề Tự luận • Phần I: "${essay ? essay.title : ''}"`,
      totalMinutes: 150,
      essayMinutes: 60,
      mcqMinutes: 90,
      essayMaxScore: 30,
      mcqMaxScore: 70,
      difficulty: 'Chuẩn BCA (10 Nhận biết • 14 Thông hiểu • 24 Vận dụng + 2 nhóm + 6 ngắn)',
      essay,
      questions
    };
  }

  window.CA4_TOTAL_EXAM_CODES = TOTAL_EXAM_CODES;
  window.CA4_EXAM_INDEX = examIndexList;
  window.CA4_DISJOINT_EXAMS = disjointExamsIndex;
  window.CA4_DISJOINT_TOTAL_WITH_REF = disjointTotalWithRef;
  window.CA4_DISJOINT_MODULES = disjointModulesList;
  window.CA4_DISJOINT_TOPICS = disjointTopicsList;
  window.CA4_FORMAT_TOPICS = formatTopicsList;
  window.CA4_NORM_PROMPT_KEY = normPromptKey;
  window.CA4_RANDOM_POOL_STATS = {
    singleNb: randSingleNb.length,
    singleTh: randSingleTh.length,
    singleVd: randSingleVd.length,
    singleTotal: randSingleNb.length + randSingleTh.length + randSingleVd.length,
    groupCount: randGroups.length,
    groupQuestions: randGroups.length * 3,
    shortTotal: randShort.length,
    totalMcq: randSingleNb.length + randSingleTh.length + randSingleVd.length + randGroups.length * 3 + randShort.length,
    essayTotal: essayPool.length
  };
  window.generateRandomCA4Exam = generateRandomCA4Exam;
  window.getCA4ExamById = buildExamById;
  window.CA4_ESSAY_BANK = essayPool;
  window.CA4_MASTER_BANK = {
    singlePool,
    groupPool,
    shortPool
  };
  window.CA4_UNIQUENESS_REPORT = {
    totalCodes: TOTAL_EXAM_CODES,
    uniqueSignatures: seenSignatures.size,
    disjointExamCount: MAX_DISJOINT_EXAMS,
    disjointTotalWithRef: disjointTotalWithRef,
    disjointUniqueMcqCount: disjointTotalWithRef * 60,
    disjointModuleCount: disjointModulesList.length,
    uniqueGlobalQuestions: uniqueFlatAll.length,
    essayCount: essayPool.length,
    singlePoolCount: singlePool.length,
    singleByLevel: {
      nhanBiet: singleNhanBiet.length,
      thongHieu: singleThongHieu.length,
      vanDung: singleVanDung.length
    },
    groupPoolCount: groupPool.length,
    groupQuestionsCount: groupPool.reduce((sum, g) => sum + ((g.questions && g.questions.length) || 0), 0),
    shortPoolCount: shortPool.length,
    updated2025Count: updated2025Count
  };
})();
