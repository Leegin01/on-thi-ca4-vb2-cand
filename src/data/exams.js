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
    window.CA4_DOCS_2025_2026_EXTRA || []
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
    window.CA4_NQ66_EXTRA_GROUPS || []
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
    window.CA4_COUNT_SHORT_EXTRA || []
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

  function sampleWithRng(arr, k, rng) {
    const n = arr.length;
    const count = Math.min(k, n);
    if (count <= 0) return [];
    const swapped = new Map();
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

  function buildExamById(examIdOrIndex) {
    if (examIdOrIndex === 'exam-ref-2026' && window.CA4_OFFICIAL_REF_2026) {
      return window.CA4_OFFICIAL_REF_2026;
    }
    let idxNum = 1;
    if (typeof examIdOrIndex === 'number') {
      idxNum = examIdOrIndex;
    } else if (typeof examIdOrIndex === 'string') {
      const m = examIdOrIndex.match(/(\d+)/);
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

  window.CA4_TOTAL_EXAM_CODES = TOTAL_EXAM_CODES;
  window.CA4_EXAM_INDEX = examIndexList;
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
