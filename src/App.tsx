import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Plus, 
  Trash2, 
  X, 
  Vibrate, 
  Settings, 
  Info, 
  Image as ImageIcon,
  Check,
  ChevronLeft,
  Smartphone,
  Camera,
  Sparkles,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { GoogleGenAI, Type } from "@google/genai";

// --- AI Initialization ---
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// --- Types ---
type Material = 'Silk' | 'Knit' | 'Denim' | 'Leather' | 'Fur' | 'Cotton' | 'Linen';

interface Outfit {
  id: string;
  name: string;
  description: string;
  material: Material;
  image: string;
  createdAt: number;
}

const MATERIAL_LABELS: Record<Material, string> = {
  Silk: '실크',
  Knit: '니트',
  Denim: '데님',
  Leather: '가죽',
  Fur: '퍼/털',
  Cotton: '면',
  Linen: '린넨'
};

const HAPTIC_PATTERNS: Record<Material, number[]> = {
  Silk: [10, 80, 10],
  Knit: [30, 40, 30, 40, 30],
  Denim: [80],
  Leather: [100, 50, 100],
  Fur: [15, 20, 15, 20, 15],
  Cotton: [40],
  Linen: [25, 30, 50]
};

// --- Utilities ---
const getLocalStorage = <T,>(key: string, defaultValue: T): T => {
  const stored = localStorage.getItem(key);
  if (!stored) return defaultValue;
  try {
    return JSON.parse(stored);
  } catch {
    return defaultValue;
  }
};

const setLocalStorage = <T,>(key: string, value: T): void => {
  localStorage.setItem(key, JSON.stringify(value));
};

export default function App() {
  const [outfits, setOutfits] = useState<Outfit[]>(() => getLocalStorage<Outfit[]>('touch-closet-outfits', []));
  const [isHapticEnabled, setIsHapticEnabled] = useState<boolean>(() => getLocalStorage<boolean>('touch-closet-haptic-enabled', true));
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [selectedOutfit, setSelectedOutfit] = useState<Outfit | null>(null);
  const [vibrateSupported, setVibrateSupported] = useState<boolean>(false);

  // Form State
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newMaterial, setNewMaterial] = useState<Material>('Cotton');
  const [newImage, setNewImage] = useState<string | null>(null);

  const vibrationTimerRef = useRef<NodeJS.Timeout | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setVibrateSupported('vibrate' in navigator);
  }, []);

  useEffect(() => {
    setLocalStorage('touch-closet-outfits', outfits);
  }, [outfits]);

  useEffect(() => {
    setLocalStorage('touch-closet-haptic-enabled', isHapticEnabled);
  }, [isHapticEnabled]);

  const handleVibrate = useCallback((material: Material) => {
    if (!isHapticEnabled || !vibrateSupported) return;
    
    // Throttle vibration
    if (vibrationTimerRef.current) return;

    const pattern = HAPTIC_PATTERNS[material];
    navigator.vibrate(pattern);

    vibrationTimerRef.current = setTimeout(() => {
      vibrationTimerRef.current = null;
    }, 150);
  }, [isHapticEnabled, vibrateSupported]);

  const stopVibrate = () => {
    if (vibrationTimerRef.current) {
      clearTimeout(vibrationTimerRef.current);
      vibrationTimerRef.current = null;
    }
    navigator.vibrate(0);
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setNewImage(reader.result as string);
        analyzeImage(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const startCamera = async () => {
    setIsCameraOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: 'environment' } 
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err) {
      console.error("Camera error:", err);
      alert("카메라를 시작할 수 없습니다. 권한을 확인해주세요.");
      setIsCameraOpen(false);
    }
  };

  const stopCamera = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach(track => track.stop());
      videoRef.current.srcObject = null;
    }
    setIsCameraOpen(false);
  };

  const takePhoto = () => {
    if (videoRef.current && canvasRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg');
        setNewImage(dataUrl);
        stopCamera();
        analyzeImage(dataUrl);
      }
    }
  };

  const analyzeImage = async (base64Image: string) => {
    if (!base64Image) return;
    
    setIsAnalyzing(true);
    try {
      // Remove data prefix
      const base64Data = base64Image.split(',')[1];
      
      const prompt = `Analyze this clothing image. Provide:
1. A concise, clear name for the item in Korean.
2. A detailed description in Korean (color, style, features) for a visually impaired user.
3. Classify the primary material into exactly one of these: Silk, Knit, Denim, Leather, Fur, Cotton, Linen.

Return ONLY a JSON object.`;

      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: [
          {
            parts: [
              { text: prompt },
              { inlineData: { data: base64Data, mimeType: "image/jpeg" } }
            ]
          }
        ],
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              description: { type: Type.STRING },
              material: { 
                type: Type.STRING,
                enum: ['Silk', 'Knit', 'Denim', 'Leather', 'Fur', 'Cotton', 'Linen']
              },
            },
            required: ['name', 'description', 'material']
          }
        }
      });

      const result = JSON.parse(response.text);
      setNewName(result.name);
      setNewDesc(result.description);
      setNewMaterial(result.material as Material);
      
      // Haptic feedback once analysis is done
      handleVibrate(result.material as Material);
    } catch (error) {
      console.error("AI Analysis failed:", error);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const saveOutfit = () => {
    if (!newName || !newImage) {
      alert('옷 이름과 사진은 필수입니다.');
      return;
    }

    const outfit: Outfit = {
      id: Math.random().toString(36).substring(2, 11),
      name: newName,
      description: newDesc,
      material: newMaterial,
      image: newImage,
      createdAt: Date.now()
    };

    setOutfits(prev => [outfit, ...prev]);
    setIsUploadOpen(false);
    resetForm();
  };

  const deleteOutfit = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirm('이 옷을 삭제하시겠습니까?')) {
      setOutfits(prev => prev.filter(o => o.id !== id));
    }
  };

  const resetForm = () => {
    setNewName('');
    setNewDesc('');
    setNewMaterial('Cotton');
    setNewImage(null);
  };

  return (
    <div className="min-h-screen bg-[#F3F0F8] text-[#2D2438] font-sans pb-20">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/80 backdrop-blur-md border-b border-[#E0D7EE] px-6 py-4 shadow-sm">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <h1 className="text-2xl font-bold text-[#6D4C9B]">Touch Closet</h1>
          <div className="flex items-center gap-3">
            <button 
              onClick={() => setIsHapticEnabled(!isHapticEnabled)}
              className={`p-2 rounded-full transition-all flex items-center gap-2 ${isHapticEnabled ? 'bg-[#6D4C9B] text-white' : 'bg-[#E0D7EE] text-[#6D4C9B]'}`}
              aria-label={isHapticEnabled ? '진동 켜짐' : '진동 꺼짐'}
              title={isHapticEnabled ? '진동 끄기' : '진동 켜기'}
            >
              <Vibrate size={20} />
              <span className="text-sm font-medium hidden sm:inline">{isHapticEnabled ? 'ON' : 'OFF'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Hero / Description */}
      <section className="max-w-2xl mx-auto px-6 py-8">
        <div className="bg-white rounded-3xl p-6 shadow-xl shadow-purple-900/5 mb-8">
          <p className="text-lg font-medium leading-relaxed mb-4">
            Touch Closet은 옷의 사진과 소재 정보를 저장하고, 사진 위를 손가락으로 문질러 소재별 햅틱 패턴을 체험할 수 있는 패션 보조 앱입니다.
          </p>
          <div className="flex items-start gap-2 p-3 bg-amber-50 rounded-xl border border-amber-100 italic text-xs text-amber-800">
            <Info size={16} className="shrink-0 mt-0.5" />
            <p>
              본 프로토타입은 실제 촉감을 완전히 재현하는 것이 아니라, 소재 정보를 진동 패턴으로 보조 전달하는 실험용 웹앱입니다. 기기와 브라우저에 따라 햅틱 기능이 작동하지 않을 수 있습니다.
            </p>
          </div>
          {!vibrateSupported && (
            <div className="mt-4 flex items-center gap-2 p-3 bg-rose-50 text-rose-700 rounded-xl border border-rose-100 text-sm font-medium">
              <Smartphone size={18} />
              <p>이 기기에서는 햅틱(진동)을 지원하지 않습니다. 햅틱은 Android 모바일 환경에 최적화되어 있습니다.</p>
            </div>
          )}
        </div>

        {/* Action Bar */}
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-xl font-bold flex items-center gap-2">
            내 옷장 <span className="text-[#6D4C9B]/60 text-base">({outfits.length})</span>
          </h2>
          <button 
            onClick={() => setIsUploadOpen(true)}
            className="flex items-center gap-2 bg-[#6D4C9B] hover:bg-[#5A3E80] text-white px-5 py-2.5 rounded-full font-bold transition-transform active:scale-95 shadow-lg shadow-purple-900/20"
            aria-label="새 옷 추가"
          >
            <Plus size={20} />
            추가하기
          </button>
        </div>

        {/* Pinterest-style Grid */}
        <div className="columns-2 gap-4 sm:columns-3 lg:columns-4">
          <AnimatePresence>
            {outfits.map((outfit) => (
              <motion.div
                key={outfit.id}
                layoutId={outfit.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="break-inside-avoid mb-4 group cursor-pointer"
                onClick={() => setSelectedOutfit(outfit)}
              >
                <div className="bg-white rounded-2xl overflow-hidden shadow-md hover:shadow-xl transition-shadow border border-[#E0D7EE]/50">
                  <div className="relative aspect-[3/4] overflow-hidden bg-gray-100">
                    <img 
                      src={outfit.image} 
                      alt={outfit.description || outfit.name} 
                      className="w-full h-full object-cover transition-transform group-hover:scale-105"
                    />
                    <div className="absolute top-2 right-2 flex gap-1">
                      <button
                        onClick={(e) => deleteOutfit(outfit.id, e)}
                        className="p-2 bg-white/90 backdrop-blur text-rose-500 rounded-full hover:bg-rose-50 transition-colors shadow-sm"
                        aria-label={`${outfit.name} 삭제`}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                  <div className="p-4">
                    <h3 className="font-bold text-base mb-1 truncate">{outfit.name}</h3>
                    {outfit.description && (
                      <p className="text-xs text-[#6D4C9B]/70 line-clamp-2 mb-2 leading-relaxed">
                        {outfit.description}
                      </p>
                    )}
                    <span className="inline-block px-2.5 py-1 bg-[#6D4C9B]/10 text-[#6D4C9B] text-[10px] font-bold rounded-md uppercase tracking-wider">
                      {MATERIAL_LABELS[outfit.material]}
                    </span>
                  </div>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        {outfits.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-[#6D4C9B]/40 opacity-50">
            <div className="p-6 bg-white rounded-full mb-4 shadow-inner">
              <Plus size={48} />
            </div>
            <p className="text-lg font-medium">아직 저장된 옷이 없습니다.</p>
            <p className="text-sm">추가하기 버튼을 눌러 첫 번째 옷을 등록해보세요.</p>
          </div>
        )}
      </section>

      {/* Upload Modal */}
      <AnimatePresence>
        {isUploadOpen && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-[#2D2438]/60 backdrop-blur-sm"
              onClick={() => setIsUploadOpen(false)}
            />
            <motion.div 
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              className="relative w-full max-w-lg bg-white rounded-t-[2.5rem] sm:rounded-[2.5rem] p-8 shadow-2xl flex flex-col max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between mb-8">
                <h2 className="text-2xl font-bold">새 옷 저장하기</h2>
                <button 
                  onClick={() => setIsUploadOpen(false)}
                  className="p-2 hover:bg-gray-100 rounded-full transition-colors"
                  aria-label="닫기"
                >
                  <X />
                </button>
              </div>

              <div className="space-y-6">
                {/* Image Upload */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-sm font-bold text-[#6D4C9B]">사진 등록</label>
                    {isAnalyzing && (
                      <div 
                        className="flex items-center gap-2 text-[#6D4C9B] animate-pulse"
                        role="status"
                        aria-live="polite"
                      >
                        <Loader2 size={14} className="animate-spin" />
                        <span className="text-[10px] font-bold">AI가 사진을 분석하고 있습니다...</span>
                      </div>
                    )}
                  </div>
                  <div className="relative aspect-video rounded-2xl bg-[#F3F0F8] border-2 border-dashed border-[#E0D7EE] overflow-hidden flex items-center justify-center group">
                    {isCameraOpen ? (
                      <div className="absolute inset-0 z-10 flex flex-col items-center bg-black">
                        <video 
                          ref={videoRef} 
                          autoPlay 
                          playsInline 
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute bottom-4 flex items-center gap-4">
                          <button 
                            onClick={takePhoto}
                            className="w-16 h-16 rounded-full bg-white border-4 border-[#6D4C9B] shadow-lg flex items-center justify-center transition-transform active:scale-90"
                            aria-label="사진 촬영"
                          >
                            <div className="w-10 h-10 rounded-full bg-[#6D4C9B]" />
                          </button>
                          <button 
                            onClick={stopCamera}
                            className="p-3 bg-white/20 backdrop-blur rounded-full text-white"
                            aria-label="카메라 끄기"
                          >
                            <X size={24} />
                          </button>
                        </div>
                      </div>
                    ) : null}
                    
                    {newImage ? (
                      <>
                        <img src={newImage} alt="Preview" className="w-full h-full object-cover" />
                        <div className="absolute inset-0 bg-black/20 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                           <button 
                             onClick={() => analyzeImage(newImage)}
                             className="flex items-center gap-2 bg-white text-[#6D4C9B] px-4 py-2 rounded-full font-bold shadow-lg text-sm"
                           >
                             <Sparkles size={16} />
                             다시 분석하기
                           </button>
                        </div>
                        <button 
                          onClick={() => {
                            setNewImage(null);
                            resetForm();
                          }}
                          className="absolute top-2 right-2 p-2 bg-white/80 rounded-full text-rose-500 shadow-sm"
                          aria-label="사진 삭제"
                        >
                          <X size={16} />
                        </button>
                      </>
                    ) : (
                      <div className="w-full h-full flex flex-col sm:flex-row divide-y sm:divide-y-0 sm:divide-x divide-[#E0D7EE]">
                        <button 
                          onClick={startCamera}
                          className="flex-1 flex flex-col items-center justify-center gap-3 p-6 hover:bg-[#6D4C9B]/5 transition-colors"
                        >
                          <Camera size={32} className="text-[#6D4C9B]" />
                          <span className="font-bold text-[#6D4C9B]">카메라로 촬영</span>
                        </button>
                        <label className="flex-1 flex flex-col items-center justify-center gap-3 p-6 cursor-pointer hover:bg-[#6D4C9B]/5 transition-colors">
                          <ImageIcon size={32} className="text-[#6D4C9B]/40" />
                          <div className="text-center">
                            <p className="font-bold text-[#6D4C9B]">갤러리에서 선택</p>
                            <p className="text-[10px] text-[#6D4C9B]/60 italic">AI가 자동 분석합니다</p>
                          </div>
                          <input type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
                        </label>
                      </div>
                    )}
                  </div>
                  <canvas ref={canvasRef} className="hidden" />
                </div>

                {/* Name */}
                <div>
                  <label htmlFor="outfit-name" className="block text-sm font-bold text-[#6D4C9B] mb-2 uppercase tracking-wide">
                    옷 이름
                  </label>
                  <input 
                    id="outfit-name"
                    type="text" 
                    value={newName} 
                    onChange={e => setNewName(e.target.value)}
                    placeholder="예: 최애 보라색 셔츠"
                    className="w-full bg-[#F3F0F8] border border-transparent focus:border-[#6D4C9B] focus:ring-2 focus:ring-[#6D4C9B]/20 rounded-xl px-4 py-3 outline-none transition-all placeholder:text-[#6D4C9B]/40"
                  />
                </div>

                {/* Description */}
                <div>
                  <label htmlFor="outfit-desc" className="block text-sm font-bold text-[#6D4C9B] mb-2 uppercase tracking-wide">
                    설명 (색상, 디자인 등)
                  </label>
                  <textarea 
                    id="outfit-desc"
                    value={newDesc} 
                    onChange={e => setNewDesc(e.target.value)}
                    placeholder="예: 은은한 연보라색에 흰색 단추가 달린 긴팔 셔츠. 깃이 큼."
                    rows={3}
                    className="w-full bg-[#F3F0F8] border border-transparent focus:border-[#6D4C9B] focus:ring-2 focus:ring-[#6D4C9B]/20 rounded-xl px-4 py-3 outline-none transition-all resize-none placeholder:text-[#6D4C9B]/40"
                  />
                </div>

                {/* Material Select */}
                <div>
                  <label className="block text-sm font-bold text-[#6D4C9B] mb-4 uppercase tracking-wide">
                    소재 선택
                  </label>
                  <div className="grid grid-cols-2 xs:grid-cols-3 gap-2">
                    {(Object.keys(MATERIAL_LABELS) as Material[]).map((mat) => (
                      <button
                        key={mat}
                        onClick={() => {
                          setNewMaterial(mat);
                          handleVibrate(mat);
                        }}
                        className={`px-3 py-3 rounded-xl border-2 text-sm font-bold transition-all flex items-center justify-center gap-2 ${
                          newMaterial === mat 
                            ? 'bg-[#6D4C9B] border-[#6D4C9B] text-white shadow-md shadow-purple-900/20' 
                            : 'bg-white border-[#E0D7EE] text-[#6D4C9B] hover:border-[#6D4C9B]'
                        }`}
                      >
                        {newMaterial === mat && <Check size={14} />}
                        {MATERIAL_LABELS[mat]}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-[#6D4C9B]/60 mt-3 text-center">
                    소재를 터치하면 해당 진동 패턴을 미리 들어볼(느껴볼) 수 있습니다.
                  </p>
                </div>

                <button 
                  onClick={saveOutfit}
                  className="w-full bg-[#6D4C9B] hover:bg-[#5A3E80] text-white py-4 rounded-2xl font-bold text-lg transition-transform active:scale-95 shadow-xl shadow-purple-900/20 mt-4 disabled:opacity-50 flex items-center justify-center gap-3"
                  disabled={!newName || !newImage || isAnalyzing}
                  aria-label={isAnalyzing ? "AI 분석 중입니다. 잠시만 기다려주세요." : "옷 정보를 옷장에 저장합니다."}
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 size={24} className="animate-spin" aria-hidden="true" />
                      AI 분석 중...
                    </>
                  ) : (
                    <>저장하기</>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Detail Modal / Haptic Interaction */}
      <AnimatePresence>
        {selectedOutfit && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-0 sm:p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-[#2D2438]/90 backdrop-blur-md"
              onClick={() => setSelectedOutfit(null)}
            />
            <motion.div 
              layoutId={selectedOutfit.id}
              className="relative w-full max-w-2xl bg-white sm:rounded-[2.5rem] overflow-hidden flex flex-col max-h-screen sm:max-h-[90vh]"
            >
              {/* Interaction Canvas */}
              <div 
                className="relative flex-1 bg-black overflow-hidden group touch-none select-none"
                onPointerDown={() => handleVibrate(selectedOutfit.material)}
                onPointerMove={() => handleVibrate(selectedOutfit.material)}
                onPointerUp={stopVibrate}
                onPointerLeave={stopVibrate}
                onPointerCancel={stopVibrate}
              >
                <img 
                  src={selectedOutfit.image} 
                  alt={selectedOutfit.name} 
                  className="w-full h-full object-contain pointer-events-none"
                />
                
                {/* Guideline Overlay */}
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-0 group-active:opacity-100 transition-opacity">
                  <div className="bg-white/10 backdrop-blur text-white px-4 py-2 rounded-full border border-white/20 text-sm font-medium">
                    진동 감지 중...
                  </div>
                </div>

                <button 
                  onClick={() => setSelectedOutfit(null)}
                  className="absolute top-6 left-6 p-2 bg-black/40 backdrop-blur text-white rounded-full hover:bg-black/60 transition-colors border border-white/10"
                  aria-label="돌아가기"
                >
                  <ChevronLeft size={28} />
                </button>
              </div>

              {/* Info Area */}
              <div className="p-8 bg-white border-t border-[#E0D7EE]">
                <div className="flex items-start justify-between gap-4 mb-4">
                  <div className="flex-1">
                    <h2 className="text-2xl font-bold mb-1">{selectedOutfit.name}</h2>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 bg-[#6D4C9B] text-white text-xs font-black rounded uppercase">
                        {MATERIAL_LABELS[selectedOutfit.material]}
                      </span>
                      <span className="text-xs text-[#6D4C9B]/60 font-medium tracking-tight">
                        {new Date(selectedOutfit.createdAt).toLocaleDateString()} 저장됨
                      </span>
                    </div>
                  </div>
                  <div className={`flex items-center gap-2 px-4 py-2 rounded-xl border-2 transition-all ${isHapticEnabled ? 'border-[#6D4C9B] bg-[#6D4C9B]/5 text-[#6D4C9B]' : 'border-gray-200 bg-gray-50 text-gray-400'}`}>
                    <Vibrate size={18} className={isHapticEnabled ? 'animate-pulse' : ''} />
                    <span className="text-sm font-bold uppercase">{isHapticEnabled ? 'Haptic ON' : 'Haptic OFF'}</span>
                  </div>
                </div>

                <div className="bg-[#F3F0F8] p-4 rounded-2xl mb-6">
                  <p className="text-base text-[#2D2438]/80 leading-relaxed font-medium">
                    {selectedOutfit.description || "등록된 설명이 없습니다."}
                  </p>
                </div>
                
                <div className="p-4 bg-purple-50 rounded-2xl flex items-center gap-3 border border-purple-100">
                  <div className="shrink-0 w-10 h-10 flex items-center justify-center bg-white rounded-full shadow-sm text-purple-600">
                    <Vibrate size={20} />
                  </div>
                  <p className="text-sm text-purple-900 font-bold leading-tight">
                    사진 위를 손가락으로 문질러 소재 햅틱을 느껴보세요. <br/>
                    <span className="text-xs font-medium text-purple-600/70">iPhone/Safari 환경에서는 햅틱 기능이 제한될 수 있습니다.</span>
                  </p>
                </div>

                <button 
                  onClick={() => setSelectedOutfit(null)}
                  className="w-full mt-6 bg-[#2D2438] text-white py-4 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-black transition-colors"
                >
                  닫기
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
