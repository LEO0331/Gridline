const { easternParts, isNyseTradingDay } = require('./us-market-calendar');
function dueAfterClose(now = new Date()) {
  const part = easternParts(now);
  return {
    due: Number(part.hour) > 16 || (Number(part.hour) === 16 && Number(part.minute) >= 15),
    marketSession: isNyseTradingDay(part),
    key: `${part.year}-${part.month}-${part.day}`,
    part,
  };
}
function createSchedulerTick(service, config, logger = console, now = () => new Date()) {
  let lastRun = '', running = false;
  return async function tick() {
    const schedule = dueAfterClose(now());
    if (running || !schedule.due || schedule.key === lastRun) return false;
    running = true;
    lastRun = schedule.key;
    try {
      logger.log('Starting scheduled source refresh for ' + schedule.key + ' ET (NYSE session: ' + schedule.marketSession + ').');
      const outcomes = [];
      for (const source of [...new Set(config.scheduleSources)]) {
        if (source === 'prices' && !schedule.marketSession) continue;
        try { outcomes.push(await service.ingest(source, true)); }
        catch (error) { outcomes.push({ source, status:'degraded', message:error.message }); }
      }
      logger.log(JSON.stringify({ scheduledRefresh: schedule.key, outcomes }));
      return true;
    } finally { running = false; }
  };
}
function startScheduler(service, config, logger = console) {
  const tick = createSchedulerTick(service, config, logger);
  const safeTick = () => { tick().catch(error => logger.error('Scheduled refresh failed: ' + error.message)); };
  safeTick();
  return setInterval(safeTick, 60000);
}
module.exports = { easternParts, dueAfterClose, createSchedulerTick, startScheduler };
