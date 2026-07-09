import { BrainCircuit, Search, Sparkles } from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import type { Task, TaskStatus } from '../lib/api';

const lanes: { id: TaskStatus; label: string }[] = [
  { id: 'backlog', label: 'Backlog' },
  { id: 'todo', label: 'To Do' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'done', label: 'Done' },
];

const tasks: Task[] = [
  { id: '1', project_id: 'demo', title: 'Design cyberpunk dashboard', status: 'todo', priority: 'high', estimate_hours: 5, tags: ['Design', 'Frontend'] },
  { id: '2', project_id: 'demo', title: 'Wire AI decomposition endpoint', status: 'in_progress', priority: 'critical', estimate_hours: 8, tags: ['AI', 'Backend'] },
  { id: '3', project_id: 'demo', title: 'Add auth test coverage', status: 'done', priority: 'medium', estimate_hours: 3, tags: ['Testing'] },
];

export function Dashboard() {
  const chartData = lanes.map((lane) => ({ name: lane.label, tasks: tasks.filter((task) => task.status === lane.id).length }));

  return (
    <main className="min-h-screen bg-slate-950 p-6 text-slate-100">
      <section className="mx-auto flex max-w-7xl flex-col gap-6">
        <header className="rounded-3xl border border-cyan-400/20 bg-slate-900/80 p-6 shadow-2xl shadow-cyan-500/10">
          <div className="mb-5 flex items-center gap-3 text-cyan-300"><BrainCircuit /> AI Task Commander</div>
          <div className="flex items-center gap-3 rounded-2xl border border-fuchsia-400/30 bg-slate-950 px-5 py-4">
            <Search className="text-fuchsia-300" />
            <input className="w-full bg-transparent text-lg outline-none" placeholder="Добавь задачу исправить баг с авторизацией и поставь высокий приоритет" />
            <Sparkles className="text-cyan-300" />
          </div>
        </header>

        <section className="grid gap-4 lg:grid-cols-4">
          {lanes.map((lane) => (
            <div key={lane.id} className="rounded-2xl border border-slate-700 bg-slate-900/70 p-4">
              <h2 className="mb-4 font-semibold text-cyan-200">{lane.label}</h2>
              <div className="space-y-3">
                {tasks.filter((task) => task.status === lane.id).map((task) => (
                  <article key={task.id} draggable className="rounded-xl border border-slate-700 bg-slate-950 p-4 shadow-lg">
                    <div className="mb-2 text-sm uppercase tracking-wide text-fuchsia-300">{task.priority}</div>
                    <h3 className="font-medium">{task.title}</h3>
                    <p className="mt-2 text-sm text-slate-400">{task.estimate_hours}h · {task.tags.join(', ')}</p>
                  </article>
                ))}
              </div>
            </div>
          ))}
        </section>

        <section className="rounded-2xl border border-slate-700 bg-slate-900/70 p-5">
          <h2 className="mb-4 font-semibold text-cyan-200">Analytics</h2>
          <div className="h-64"><ResponsiveContainer><BarChart data={chartData}><XAxis dataKey="name" stroke="#94a3b8" /><Tooltip /><Bar dataKey="tasks" fill="#22d3ee" /></BarChart></ResponsiveContainer></div>
        </section>
      </section>
    </main>
  );
}
