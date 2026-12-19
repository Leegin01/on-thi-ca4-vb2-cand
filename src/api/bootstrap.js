import { jsonResponse, optionsResponse } from './_lib/http.js';
import { getRedis, KEYS, getSystemConfig, getCustomExams } from './_lib/store.js';

export function OPTIONS() {
  return optionsResponse();
}

export async function GET() {
  try {
    const redis = getRedis();
    const [config, customExams, usernames] = await Promise.all([
      getSystemConfig(redis),
      getCustomExams(redis),
      redis.smembers(KEYS.usersIndex)
    ]);

    const leaderboard = [];
    if (Array.isArray(usernames) && usernames.length) {
      await Promise.all(
        usernames.slice(0, 200).map(async (uname) => {
          const [u, uData] = await Promise.all([redis.get(KEYS.user(uname)), redis.get(KEYS.userData(uname))]);
          if (!u || u.status === 'locked') return;
          const exams = (uData && Array.isArray(uData.fullExams)) ? uData.fullExams : [];
          if (!exams.length) return;
          const bestMcq = exams.reduce((mx, e) => Math.max(mx, Number(e.mcqScore) || 0), 0);
          const avgMcq = exams.reduce((s, e) => s + (Number(e.mcqScore) || 0), 0) / exams.length;
          leaderboard.push({
            displayName: u.displayName || uname,
            sbd: u.sbd || '',
            school: u.school || '',
            role: u.role,
            bestMcq: Number(bestMcq.toFixed(2)),
            avgMcq: Number(avgMcq.toFixed(2)),
            examCount: exams.length
          });
        })
      );
      leaderboard.sort((a, b) => b.bestMcq - a.bestMcq || b.avgMcq - a.avgMcq || b.examCount - a.examCount);
    }

    return jsonResponse({
      ok: true,
      config,
      customExams,
      leaderboard: leaderboard.slice(0, 10),
      serverTime: Date.now()
    });
  } catch (err) {
    console.error('bootstrap error:', err);
    return jsonResponse({ ok: false, error: 'Không thể tải cấu hình hệ thống.' }, 500);
  }
}
