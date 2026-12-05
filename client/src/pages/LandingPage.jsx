/**
 * @file pages/LandingPage.jsx
 * @description Public SaaS marketing & pricing page for the Ob/Gyn Clinic Cloud Platform.
 */

import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Stethoscope, Check, ShieldCheck, Activity, Baby, Pill,
  FileText, ArrowRight, Sparkles,
} from 'lucide-react';
import { api } from '../api/index';
import { Button } from '../components/ui/Button';
import { formatCurrency } from '../utils/formatters';

const FEATURES = [
  { icon: Activity, title: 'Live 5-Stage Clinic Queue', desc: 'Seamless handoff from Reception check-in to Assistant triage to Main Doctor consultation.' },
  { icon: Baby, title: 'Obstetric & EDD Engine', desc: 'Auto-calculate Gestational Age and EDD from LMP or ultrasound biometry dating.' },
  { icon: Pill, title: 'Egyptian Ob/Gyn Drug DB', desc: 'Pre-loaded Egyptian market medications, clinic favorites, and instant A5 prescription printing.' },
  { icon: FileText, title: 'Ultrasound & EMR Timeline', desc: 'Store ultrasound scans securely per tenant and access full longitudinal patient history.' },
  { icon: ShieldCheck, title: 'Strict Role & Tenant Isolation', desc: 'Receptionists never see medical history; every clinic workspace is completely isolated.' },
  { icon: Sparkles, title: 'Shift-End & Monthly Finance', desc: 'End-of-shift cash reconciliation plus daily, weekly, and monthly clinic revenue analytics.' },
];

export default function LandingPage() {
  const { data: plansData } = useQuery({
    queryKey: ['saas', 'plans'],
    queryFn: api.saas.getPlans,
  });

  const plans = plansData?.data || [];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navbar */}
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary-500 flex items-center justify-center">
              <Stethoscope size={20} className="text-white" />
            </div>
            <div>
              <span className="font-bold text-white text-base">Ob/Gyn Cloud</span>
              <span className="ml-2 text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary-500/20 text-primary-300 border border-primary-500/30">
                SaaS
              </span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Link to="/login">
              <Button variant="ghost" size="sm" className="text-slate-300 hover:text-white hover:bg-slate-800">
                Sign In
              </Button>
            </Link>
            <Link to="/signup">
              <Button size="sm" rightIcon={<ArrowRight size={14} />}>
                Start Free Trial
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="max-w-6xl mx-auto px-5 py-20 text-center">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary-500/10 border border-primary-500/30 text-primary-300 text-xs font-medium mb-6">
          <Sparkles size={13} /> Multi-Tenant Ob/Gyn Practice Management SaaS
        </div>
        <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white max-w-3xl mx-auto leading-tight">
          Run Your Obstetrics &amp; Gynecology Clinic in the Cloud
        </h1>
        <p className="text-slate-400 text-base sm:text-lg max-w-2xl mx-auto mt-5">
          Unite your Reception, Assistant Doctor, and Main Doctor in one fast workspace — complete with live patient queues, pregnancy calculators, ultrasound attachments, and Egyptian e-prescriptions.
        </p>
        <div className="flex items-center justify-center gap-4 mt-8 flex-wrap">
          <Link to="/signup">
            <Button size="lg" rightIcon={<ArrowRight size={16} />}>
              Launch Your Clinic (14-Day Free Trial)
            </Button>
          </Link>
          <Link to="/login">
            <Button size="lg" variant="outline" className="border-slate-700 text-slate-200 hover:bg-slate-900">
              Sign In to Existing Clinic
            </Button>
          </Link>
        </div>
      </section>

      {/* Features */}
      <section className="max-w-6xl mx-auto px-5 py-12">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {FEATURES.map((f, idx) => {
            const Icon = f.icon;
            return (
              <div key={idx} className="bg-slate-900/70 border border-slate-800 rounded-2xl p-6">
                <div className="w-10 h-10 rounded-xl bg-primary-500/15 text-primary-400 flex items-center justify-center mb-4">
                  <Icon size={20} />
                </div>
                <h3 className="font-semibold text-white mb-1.5">{f.title}</h3>
                <p className="text-sm text-slate-400 leading-relaxed">{f.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Pricing */}
      <section className="max-w-6xl mx-auto px-5 py-16">
        <div className="text-center mb-10">
          <h2 className="text-3xl font-bold text-white">Simple, Transparent Clinic Plans</h2>
          <p className="text-slate-400 text-sm mt-2">Every new clinic starts with a 14-day Pro trial. Upgrade or switch anytime.</p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {plans.map(plan => (
            <div
              key={plan.id}
              className={`rounded-2xl p-6 border flex flex-col justify-between ${
                plan.id === 'pro'
                  ? 'bg-slate-900 border-primary-500 shadow-2xl shadow-primary-950/50'
                  : 'bg-slate-900/60 border-slate-800'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-lg font-bold text-white">{plan.name}</h3>
                  {plan.id === 'pro' && (
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-primary-500 text-white font-medium">Recommended</span>
                  )}
                </div>
                <p className="text-3xl font-extrabold text-primary-400 mb-5">
                  {formatCurrency(plan.price_monthly)} <span className="text-xs font-normal text-slate-400">/ month</span>
                </p>
                <ul className="space-y-2.5 mb-8">
                  {(plan.features || []).map((feat, i) => (
                    <li key={i} className="text-sm text-slate-300 flex items-start gap-2">
                      <Check size={16} className="text-primary-400 shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <Link to={`/signup?plan=${plan.id}`}>
                <Button fullWidth variant={plan.id === 'pro' ? 'primary' : 'outline'} className={plan.id !== 'pro' ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : ''}>
                  Start with {plan.name}
                </Button>
              </Link>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t border-slate-900 py-8 text-center text-xs text-slate-500">
        Ob/Gyn Clinic Cloud SaaS Platform · Multi-Tenant EMR, Queue &amp; Billing
      </footer>
    </div>
  );
}
