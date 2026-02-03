import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Subject, MistakeEntry, ExamConfig } from './types';
import ReviewTracker from './components/ReviewTracker';
import MistakeLog from './components/MistakeLog';
import { BookMarked, AlertOctagon, GraduationCap, CalendarClock, CheckCircle2, Edit3, Trash2, Cloud, CloudOff, RefreshCw, Loader2, Settings } from 'lucide-react';
import { initGoogleScripts, signInToGoogle, saveToDrive, loadFromDrive, DriveData } from './services/driveService';

// Provided Client ID
const PREDEFINED_CLIENT_ID = "469734380759-a2vflb8n3dqmgqcmu7bjibpck1t05iof.apps.googleusercontent.com";

// Default initial data
const INITIAL_SUBJECTS: Subject[] = [
  {
    id: 'sub-1',
    name: 'Direito Constitucional',
    topics: [
      { id: 'top-1', name: 'Direitos Fundamentais', reviews: [], targetQty: 10 },
      { id: 'top-2', name: 'Organização do Estado', reviews: [], targetQty: 20 }
    ]
  },
  {
    id: 'sub-2',
    name: 'Português',
    topics: []
  }
];

// Helper for safe local storage parsing
function loadFromStorage<T>(key: string, defaultValue: T): T {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : defaultValue;
  } catch (error) {
    console.error(`Error loading ${key} from localStorage:`, error);
    return defaultValue;
  }
}

const App: React.FC = () => {
  // --- View State ---
  const [view, setView] = useState<'review' | 'mistakes'>('review');
  const [showConfig, setShowConfig] = useState(false);
  
  // --- Data State ---
  const [subjects, setSubjects] = useState<Subject[]>(() => 
    loadFromStorage('subjects', INITIAL_SUBJECTS)
  );
  
  const [mistakes, setMistakes] = useState<MistakeEntry[]>(() => 
    loadFromStorage('mistakes', [])
  );
  
  const [qtyPresets, setQtyPresets] = useState<number[]>(() => 
    loadFromStorage('qtyPresets', [10, 15, 20, 30, 50, 100])
  );
  
  const [exam, setExam] = useState<ExamConfig | null>(() => 
    loadFromStorage('examConfig', null)
  );

  // --- Exam Editing State ---
  const [isEditingExam, setIsEditingExam] = useState(false);
  const [tempExamName, setTempExamName] = useState('');
  const [tempExamDate, setTempExamDate] = useState('');

  // --- Drive / Sync State ---
  // Use the predefined ID by default, checking local storage only if it differs significantly, 
  // but prioritizing the fix.
  const [googleClientId, setGoogleClientId] = useState(() => {
    const saved = localStorage.getItem('google_client_id');
    return (saved && saved.length > 10) ? saved : PREDEFINED_CLIENT_ID;
  });

  const [isDriveReady, setIsDriveReady] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'saved' | 'error'>('idle');
  const [lastSynced, setLastSynced] = useState<string | null>(null);

  // --- Effects for Local Persistence ---
  useEffect(() => { localStorage.setItem('subjects', JSON.stringify(subjects)); }, [subjects]);
  useEffect(() => { localStorage.setItem('mistakes', JSON.stringify(mistakes)); }, [mistakes]);
  useEffect(() => { localStorage.setItem('qtyPresets', JSON.stringify(qtyPresets)); }, [qtyPresets]);
  useEffect(() => {
    if(exam) localStorage.setItem('examConfig', JSON.stringify(exam));
    else localStorage.removeItem('examConfig');
  }, [exam]);

  // --- Google Drive Init ---
  useEffect(() => {
    if (googleClientId) {
      initGoogleScripts(googleClientId, () => {
        console.log("Google Scripts Initialized with ID:", googleClientId);
        setIsDriveReady(true);
      });
      localStorage.setItem('google_client_id', googleClientId);
    }
  }, [googleClientId]);

  // --- Auto-Sync Logic (Debounced) ---
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isLoggedIn) return;

    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);

    setSyncStatus('syncing');
    
    saveTimeoutRef.current = setTimeout(async () => {
      try {
        const payload: DriveData = {
          subjects,
          mistakes,
          examConfig: exam,
          qtyPresets,
          lastUpdated: new Date().toISOString()
        };
        await saveToDrive(payload);
        setSyncStatus('saved');
        setLastSynced(new Date().toLocaleTimeString());
        setTimeout(() => setSyncStatus('idle'), 2000);
      } catch (err) {
        console.error("Auto-sync failed", err);
        setSyncStatus('error');
      }
    }, 3000); // 3 seconds debounce

    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    };
  }, [subjects, mistakes, exam, qtyPresets, isLoggedIn]);

  const handleDriveLogin = async () => {
    if (!isDriveReady) {
      // If scripts aren't ready but we have an ID, try to force a reload or wait
      if (googleClientId) {
         alert("O serviço do Google ainda está carregando. Tente novamente em alguns segundos.");
      } else {
         setShowConfig(true);
      }
      return;
    }

    try {
      await signInToGoogle();
      setIsLoggedIn(true);
      setSyncStatus('syncing');
      
      // Load data immediately after login
      const cloudData = await loadFromDrive();
      if (cloudData) {
        const confirmed = window.confirm(
          `Backup encontrado no Drive de ${new Date(cloudData.lastUpdated).toLocaleString()}.\nDeseja substituir os dados locais?`
        );
        
        if (confirmed) {
          setSubjects(cloudData.subjects || []);
          setMistakes(cloudData.mistakes || []);
          setExam(cloudData.examConfig || null);
          setQtyPresets(cloudData.qtyPresets || [10, 20, 50]);
        }
      } else {
        // First time create: Save immediately to establish the file
        const initialPayload: DriveData = {
          subjects,
          mistakes,
          examConfig: exam,
          qtyPresets,
          lastUpdated: new Date().toISOString()
        };
        await saveToDrive(initialPayload);
        alert("Novo backup criado no seu Google Drive com sucesso.");
      }
      setSyncStatus('idle');
    } catch (error: any) {
      console.error("Login failed", error);
      if (error?.error === 'popup_closed_by_user') {
        alert("O login foi cancelado (janela fechada).");
      } else {
        alert(`Falha no login Google. Erro: ${JSON.stringify(error)}. Verifique se o URL atual está autorizado no Google Cloud Console.`);
      }
    }
  };

  // --- Derived Data ---
  const totalQuestionsSolved = useMemo(() => {
    return subjects.reduce((acc, sub) => 
      acc + sub.topics.reduce((tAcc, topic) => 
        tAcc + topic.reviews.reduce((rAcc, rev) => rAcc + rev.qty, 0), 0), 0);
  }, [subjects]);

  const daysUntilExam = useMemo(() => {
      if(!exam) return null;
      const today = new Date();
      today.setHours(0,0,0,0);
      const examDate = new Date(exam.date);
      examDate.setHours(0,0,0,0);
      const diffTime = examDate.getTime() - today.getTime();
      return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  }, [exam]);

  const handleSaveExam = () => {
      if(!tempExamName || !tempExamDate) return;
      setExam({ name: tempExamName, date: tempExamDate });
      setIsEditingExam(false);
  }

  // --- Render ---
  return (
    <div className="flex flex-col h-screen w-screen bg-slate-50 overflow-hidden relative">
      
      {/* Config Modal for Google Client ID */}
      {showConfig && (
        <div className="absolute inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white p-6 rounded-xl shadow-2xl max-w-md w-full">
            <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
              <Settings className="text-slate-600" /> Configuração Google Drive
            </h3>
            <p className="text-sm text-slate-600 mb-4">
              Para salvar na nuvem, você precisa de um <strong>Client ID</strong> do Google Cloud Platform habilitado para a API Google Drive.
            </p>
            <label className="block text-xs font-bold text-slate-500 mb-1">Client ID:</label>
            <input 
              className="w-full border p-2 rounded mb-4 font-mono text-sm bg-slate-50"
              placeholder="Cole seu Client ID aqui..."
              value={googleClientId}
              onChange={(e) => setGoogleClientId(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <button 
                onClick={() => setShowConfig(false)}
                className="px-4 py-2 text-slate-500 hover:bg-slate-100 rounded"
              >
                Cancelar
              </button>
              <button 
                onClick={() => {
                  if(googleClientId) {
                    setShowConfig(false);
                    window.location.reload(); // Reload to init scripts with new ID
                  }
                }}
                className="px-4 py-2 bg-indigo-600 text-white rounded hover:bg-indigo-700"
              >
                Salvar & Recarregar
              </button>
            </div>
            <p className="text-xs text-slate-400 mt-4">
              Nota: Configure as origens JavaScript autorizadas no Google Console para corresponder ao URL deste app.
            </p>
          </div>
        </div>
      )}

      {/* TOP NAVIGATION BAR */}
      <nav className="bg-slate-900 text-white shrink-0 shadow-md">
        <div className="max-w-[1920px] mx-auto">
          {/* Upper Row */}
          <div className="flex flex-col md:flex-row md:items-center justify-between p-3 gap-3 md:gap-0">
            
            {/* Logo */}
            <div className="flex items-center gap-4">
               <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-indigo-500 rounded shadow-lg shadow-indigo-500/50">
                        <GraduationCap size={20} className="text-white" />
                    </div>
                    <span className="font-bold text-base tracking-tight leading-none">
                        Concurso<span className="text-indigo-400">Master</span>
                    </span>
               </div>
            </div>

            {/* Navigation Buttons */}
            <div className="flex items-center gap-1 bg-slate-800/50 p-1 rounded-xl self-start md:self-center overflow-x-auto max-w-full no-scrollbar">
               <button
                  onClick={() => setView('review')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap ${
                    view === 'review' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white hover:bg-slate-800'
                  }`}
               >
                  <BookMarked size={16} />
                  Revisão
               </button>
               <button
                  onClick={() => setView('mistakes')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap ${
                    view === 'mistakes' ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-400 hover:text-white hover:bg-slate-800'
                  }`}
               >
                  <AlertOctagon size={16} />
                  Erros
               </button>
            </div>

            {/* Right Side: Sync & Stats */}
            <div className="flex items-center gap-4">
                 
                 {/* Sync Controls */}
                 <div className="flex items-center gap-2">
                    {!isLoggedIn ? (
                      <button 
                        onClick={handleDriveLogin}
                        className="flex items-center gap-2 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded text-xs text-slate-300 border border-slate-700 transition-colors"
                        title={isDriveReady ? "Conectar ao Google Drive" : "Carregando serviços..."}
                      >
                         {isDriveReady ? <CloudOff size={14} /> : <Loader2 size={14} className="animate-spin" />}
                         <span className="hidden sm:inline">{isDriveReady ? "Conectar Drive" : "Carregando..."}</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-2 px-3 py-1.5 bg-indigo-900/30 border border-indigo-500/30 rounded text-xs">
                        {syncStatus === 'syncing' ? (
                          <RefreshCw size={14} className="animate-spin text-indigo-400" />
                        ) : syncStatus === 'error' ? (
                          <CloudOff size={14} className="text-red-400" />
                        ) : (
                          <Cloud size={14} className="text-emerald-400" />
                        )}
                        <span className="hidden sm:inline text-indigo-200">
                          {syncStatus === 'syncing' ? 'Salvando...' : syncStatus === 'error' ? 'Erro' : 'Salvo na Nuvem'}
                        </span>
                      </div>
                    )}
                 </div>

                 {/* Desktop Stats */}
                 <div className="hidden md:flex items-center gap-4 border-l border-slate-700 pl-4">
                    <div className="flex flex-col items-end leading-none">
                        <span className="text-[10px] uppercase text-slate-400 font-bold tracking-wider">Questões</span>
                        <span className="text-xl font-mono font-bold text-emerald-400">{totalQuestionsSolved}</span>
                    </div>
                 </div>
            </div>
          </div>

          {/* Lower Row: Exam Widget */}
          <div className="bg-slate-800 border-t border-slate-700 px-4 py-2 flex items-center justify-between text-xs">
              <div className="flex items-center gap-3 w-full">
                  {!isEditingExam && exam ? (
                      <div className="flex items-center gap-2 text-slate-300">
                          <CalendarClock size={14} className="text-indigo-400" />
                          <span className="font-semibold text-white">{exam.name}</span>
                          <span className="bg-indigo-900 text-indigo-200 px-1.5 py-0.5 rounded text-[10px] font-bold border border-indigo-700/50">
                             {daysUntilExam} DIAS
                          </span>
                          <div className="flex gap-1 ml-2 opacity-0 hover:opacity-100 transition-opacity group-hover:opacity-100">
                             <button onClick={() => { setIsEditingExam(true); setTempExamName(exam.name); setTempExamDate(exam.date); }} className="text-slate-500 hover:text-white"><Edit3 size={12}/></button>
                             <button onClick={() => setExam(null)} className="text-slate-500 hover:text-red-400"><Trash2 size={12}/></button>
                          </div>
                      </div>
                  ) : isEditingExam ? (
                      <div className="flex items-center gap-2 animate-in fade-in slide-in-from-left-2 duration-300">
                          <input 
                             className="bg-slate-700 text-white border border-slate-600 rounded px-2 py-1 outline-none focus:border-indigo-500 w-32 placeholder:text-slate-500"
                             placeholder="Nome Prova"
                             value={tempExamName}
                             onChange={e => setTempExamName(e.target.value)}
                          />
                          <input 
                             type="date"
                             className="bg-slate-700 text-white border border-slate-600 rounded px-2 py-1 outline-none focus:border-indigo-500"
                             value={tempExamDate}
                             onChange={e => setTempExamDate(e.target.value)}
                          />
                          <button onClick={handleSaveExam} className="bg-emerald-600 hover:bg-emerald-500 text-white px-2 py-1 rounded">OK</button>
                          <button onClick={() => setIsEditingExam(false)} className="text-slate-400 hover:text-white">X</button>
                      </div>
                  ) : (
                      <button onClick={() => setIsEditingExam(true)} className="flex items-center gap-2 text-slate-400 hover:text-indigo-300 transition-colors">
                          <CalendarClock size={14} />
                          <span>Definir data da prova</span>
                      </button>
                  )}
              </div>
          </div>
        </div>
      </nav>

      {/* Main Content Area */}
      <main className="flex-1 relative overflow-hidden flex flex-col">
        {view === 'review' && (
          <ReviewTracker 
            subjects={subjects} 
            setSubjects={setSubjects} 
            qtyPresets={qtyPresets}
            setQtyPresets={setQtyPresets}
          />
        )}
        {view === 'mistakes' && (
          <MistakeLog 
            subjects={subjects}
            mistakes={mistakes}
            setMistakes={setMistakes}
          />
        )}
      </main>
    </div>
  );
};

export default App;