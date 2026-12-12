import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as gapsApi from '../../api/gapsApi';
import { ROUTES } from '../../constants/routes';

// Topics due for review under the app scheduling rule, each showing
// the real numbers behind why it is due. Hidden when nothing is due.
const ReviewToday = () => {
  const navigate = useNavigate();
  const [data, setData] = useState(null);

  useEffect(() => {
    let active = true;
    gapsApi.getReviewQueue()
      .then((res) => { if (active) setData(res?.data || null); })
      .catch(() => { if (active) setData(null); });
    return () => { active = false; };
  }, []);

  if (!data?.queue?.length) return null;

  const practice = (item) => {
    navigate(ROUTES.QUIZ_GENERATE, {
      state: { noteId: item.noteId || undefined, topic: item.topic },
    });
  };

  return (
    <section className="premium-card animate-fade-up" aria-label="Review today">
      <div className="flex items-center gap-2 mb-1">
        <span aria-hidden="true" className="material-symbols-outlined text-primary">replay</span>
        <h3 className="text-[15px] font-bold text-on-surface">Review today</h3>
        <span className="text-[12px] font-bold px-2 py-0.5 rounded-full bg-primary-fixed/60 text-primary">
          {data.queue.length} {data.queue.length === 1 ? 'topic' : 'topics'} due
        </span>
      </div>
      <p className="text-[12px] font-semibold text-secondary mb-4">{data.rule}</p>
      <div className="space-y-3">
        {data.queue.map((item) => (
          <div key={item.topic} className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-lg border border-outline-variant bg-surface/90 p-3">
            <div className="flex-1 min-w-0 text-left">
              <p className="text-[14px] font-bold text-on-surface truncate">{item.topic}</p>
              <p className="text-[12px] font-semibold text-secondary">
                {item.reasons.join('. ')}.
              </p>
            </div>
            <button
              onClick={() => practice(item)}
              className="min-h-[40px] px-4 rounded-lg bg-primary text-white text-[12px] font-bold shrink-0"
            >
              Practice this topic
            </button>
          </div>
        ))}
      </div>
    </section>
  );
};

export default ReviewToday;
