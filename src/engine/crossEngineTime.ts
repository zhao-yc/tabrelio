export type CrossEngineTimeKind = 'clock' | 'duration';

export function mysqlTimePrecision(type: string) {
  const match = /^time(?:\s*\(\s*([0-6])\s*\))?$/i.exec(type);
  return match ? Number(match[1] ?? 0) : undefined;
}

export function postgresClockOrInterval(type: string) {
  const clock = /^(?:pg_catalog\.)?time(?:\(([0-6])\))?(?: without time zone)?$/i.exec(type);
  if (clock) return { kind: 'clock', precision: Number(clock[1] ?? 6) } as const;
  const duration = /^(?:pg_catalog\.)?interval(?:\(([0-6])\))?$/i.exec(type);
  if (duration) return { kind: 'duration', precision: Number(duration[1] ?? 6) } as const;
}

/** PostgreSQL 的 interval 必须只有时分秒。日历日与 24 小时时长在夏令时变更处的含义不同。 */
function readTimeParts(value: string, kind: CrossEngineTimeKind, precision: number) {
  const match = /^(-?)(\d{2,3}):([0-5]\d):([0-5]\d)(?:\.(\d{1,6}))?$/.exec(value);
  if (!match || match[0] !== value) return;
  const [, sign, hour, minute, second, digits = ''] = match;
  const hours = Number(hour), fraction = digits.replace(/0+$/, '');
  if (fraction.length > precision || hours > 838) return;
  if (kind === 'clock' && (sign || hours > 24 || hours === 24 && (minute !== '00' || second !== '00' || fraction))) return;
  const clock = String(hours).padStart(2, '0') + ':' + minute + ':' + second;
  const negative = sign && (hours !== 0 || minute !== '00' || second !== '00' || fraction);
  return { whole: (negative ? '-' : '') + clock, clock, fraction };
}

/** PostgreSQL 的原生文本输出省略末尾小数零，移入后可直接按同一表示回读核对。 */
export function canonicalCrossEngineTime(value: string, kind: CrossEngineTimeKind, precision = 6) {
  const parsed = readTimeParts(value, kind, precision);
  if (parsed) return parsed.whole + (parsed.fraction ? '.' + parsed.fraction : '');
}

/** InnoDB 的原生文本输出补齐声明中的小数位。MySQL 在最大绝对时长处不保留额外小数。 */
export function mysqlCrossEngineTime(value: string, kind: CrossEngineTimeKind, precision: number, dialect: 'mysql' | 'mariadb') {
  const parsed = readTimeParts(value, kind, precision);
  if (!parsed || dialect === 'mysql' && parsed.clock === '838:59:59' && parsed.fraction) return;
  return parsed.whole + (precision ? '.' + parsed.fraction.padEnd(precision, '0') : '');
}
