import { useMemo, useState } from 'react'

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

function isSameDay(left, right) {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  )
}

export default function CalendarPage() {
  const today = useMemo(() => new Date(), [])
  const [cursor, setCursor] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1),
  )

  const year = cursor.getFullYear()
  const month = cursor.getMonth()

  const cells = useMemo(() => {
    const leading = new Date(year, month, 1).getDay()
    const count = new Date(year, month + 1, 0).getDate()
    const days = []
    for (let index = 0; index < leading; index += 1) days.push(null)
    for (let day = 1; day <= count; day += 1) days.push(day)
    while (days.length % 7 !== 0) days.push(null)
    return days
  }, [year, month])

  function shiftMonth(delta) {
    setCursor(new Date(year, month + delta, 1))
  }

  return (
    <section className="workspace__panel calendar-page">
      <h2 className="page-title">캘린더</h2>
      <div className="calendar__grid">
        <article className="panel-card month-cal" aria-label="월별 캘린더">
          <div className="month-cal__head">
            <button type="button" className="text-action" onClick={() => shiftMonth(-1)}>
              이전
            </button>
            <h3 className="month-cal__title">
              {year}년 {month + 1}월
            </h3>
            <button type="button" className="text-action" onClick={() => shiftMonth(1)}>
              다음
            </button>
          </div>
          <div className="month-cal__weekdays">
            {WEEKDAYS.map((label) => (
              <span key={label} className="month-cal__weekday">
                {label}
              </span>
            ))}
          </div>
          <div className="month-cal__days" role="grid" aria-label={`${year}년 ${month + 1}월`}>
            {cells.map((day, index) => {
              const date = day == null ? null : new Date(year, month, day)
              const isToday = date != null && isSameDay(date, today)
              const className = day == null
                ? 'month-cal__day month-cal__day--empty'
                : isToday
                  ? 'month-cal__day month-cal__day--today'
                  : 'month-cal__day'
              return (
                <div
                  key={`${year}-${month}-${index}`}
                  className={className}
                  role="gridcell"
                  aria-current={isToday ? 'date' : undefined}
                >
                  {day == null ? null : <span className="month-cal__num">{day}</span>}
                </div>
              )
            })}
          </div>
        </article>
        <div className="calendar__side" />
      </div>
    </section>
  )
}
