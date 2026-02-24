import React, { useState } from 'react';
import { Upload, X, Image as ImageIcon, Download, Sparkles, Loader2 } from 'lucide-react';
import { cn } from '@/src/lib/utils';
import { GoogleGenAI } from "@google/genai";

// Types
type AspectRatio = '1:1' | '4:5' | '9:16' | '16:9';
type Emotion = 'neutral' | 'happy' | 'flirty' | 'serious' | 'surprised' | 'wink';
type GlassesShape = 'round' | 'square' | 'cat-eye' | 'aviator' | 'rectangular';

interface GenerationParams {
  aspectRatio: AspectRatio;
  clothing: string;
  scene: string;
  hasGlasses: boolean;
  glassesShape: GlassesShape;
  hasTie: boolean;
  emotion: Emotion;
}

const EMOTION_LABELS: Record<Emotion, string> = {
  neutral: 'Нейтральная',
  happy: 'Весёлая',
  flirty: 'Кокетливая',
  serious: 'Серьёзная',
  surprised: 'Удивлённая',
  wink: 'Подмигивающая',
};

const GLASSES_SHAPE_LABELS: Record<GlassesShape, string> = {
  round: 'Круглые',
  square: 'Квадратные',
  'cat-eye': 'Кошачий глаз',
  aviator: 'Авиаторы',
  rectangular: 'Прямоугольные',
};

export default function App() {
  const [referenceImages, setReferenceImages] = useState<string[]>([]);
  const [generatedImage, setGeneratedImage] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState<string | null>(null);

  const [params, setParams] = useState<GenerationParams>({
    aspectRatio: '1:1',
    clothing: 'стильный черный мужской деловой костюм, приталенный крой, модный минимализм',
    scene: 'светлый дизайнерский офис, мягкий утренний свет, уверенная и кокетливая атмосфера',
    hasGlasses: true,
    glassesShape: 'cat-eye',
    hasTie: true,
    emotion: 'flirty',
  });

  // Handle file upload
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const files = Array.from(e.target.files);
      if (referenceImages.length + files.length > 4) {
        alert("Можно загрузить не более 4 референсных изображений.");
        return;
      }

      files.forEach((file: File) => {
        const reader = new FileReader();
        reader.onloadend = () => {
          setReferenceImages(prev => [...prev, reader.result as string]);
        };
        reader.readAsDataURL(file);
      });
    }
  };

  const removeImage = (index: number) => {
    setReferenceImages(prev => prev.filter((_, i) => i !== index));
  };

  const handleGenerate = async () => {
    setError(null);
    setIsGenerating(true);

    try {
      // 1. Handle API Key Selection
      // @ts-ignore
      if (window.aistudio) {
         // @ts-ignore
         const hasKey = await window.aistudio.hasSelectedApiKey();
         if (!hasKey) {
            // @ts-ignore
            await window.aistudio.openSelectKey();
         }
      }

      // 2. Initialize GenAI
      // We prioritize API_KEY (user selected) over GEMINI_API_KEY (default)
      const getApiKey = () => {
        // Try different ways to get the key
        // @ts-ignore
        if (typeof process !== 'undefined' && process.env?.API_KEY) return process.env.API_KEY;
        // @ts-ignore
        if (typeof window !== 'undefined' && window.process?.env?.API_KEY) return window.process.env.API_KEY;
        // @ts-ignore
        if (typeof process !== 'undefined' && process.env?.GEMINI_API_KEY1) return process.env.GEMINI_API_KEY1;
        return process.env.GEMINI_API_KEY;
      };

      const apiKey = getApiKey();
      
      if (!apiKey) {
        throw new Error("API Key not found. Please select a key.");
      }

      const ai = new GoogleGenAI({ apiKey });

      // 3. Prepare Content
      const parts: any[] = [];

      // Add images
      for (const imgData of referenceImages) {
        // Remove data URL prefix
        const base64Data = imgData.split(',')[1];
        parts.push({
          inlineData: {
            data: base64Data,
            mimeType: "image/jpeg",
          },
        });
      }

      // Construct Prompt
      const fullPrompt = `
        Generate a high-quality 3D Pixar-style cartoon character based on the provided reference images.
        
        Character Description:
        - Style: 3D render, cute doll-like woman, Pixar/Disney style.
        - Appearance: Based on the facial features of the person in the reference images, but stylized as a cute 3D cartoon character.
        - Expression: ${params.emotion} (${EMOTION_LABELS[params.emotion]}).
        - Clothing: ${params.clothing}.
        - Accessories: ${params.hasGlasses ? `Wearing ${params.glassesShape} glasses` : 'No glasses'}. ${params.hasTie ? 'Wearing a tie' : ''}.
        - Setting: ${params.scene}.
        - Vibe: Fun, flirty, high quality, detailed.
        
        Important: Ensure the character looks like a high-end 3D render.
      `;
      parts.push({ text: fullPrompt });

      // Map Aspect Ratio
      let targetAspectRatio = params.aspectRatio;
      if (params.aspectRatio === '4:5') targetAspectRatio = '3:4'; // Closest supported

      // 4. Call API with Fallback
      let response;
      try {
        response = await ai.models.generateContent({
          model: 'gemini-3-pro-image-preview',
          contents: { parts: parts },
          config: {
            imageConfig: {
              aspectRatio: targetAspectRatio as any,
              imageSize: "1K",
            },
          },
        });
      } catch (firstErr: any) {
        // If permission denied or 403, try fallback model
        if (firstErr.message?.includes('403') || firstErr.message?.includes('Permission denied') || firstErr.status === 403) {
          console.warn("Permission denied for Pro model, falling back to Flash model...");
          
          // Remove imageSize for Flash model as it's not supported
          response = await ai.models.generateContent({
            model: 'gemini-2.5-flash-image',
            contents: { parts: parts },
            config: {
              imageConfig: {
                aspectRatio: targetAspectRatio as any,
              },
            },
          });
        } else {
          throw firstErr;
        }
      }

      // 5. Extract Image
      let foundImage = null;
      if (response.candidates?.[0]?.content?.parts) {
        for (const part of response.candidates[0].content.parts) {
          if (part.inlineData) {
            foundImage = `data:image/png;base64,${part.inlineData.data}`;
            break;
          }
        }
      }

      if (foundImage) {
        setGeneratedImage(foundImage);
      } else {
        throw new Error("Не удалось сгенерировать изображение. Модель могла отклонить запрос.");
      }

    } catch (err: any) {
      console.error("Generation failed:", err);
      
      // Handle Permission Denied (403) by prompting for key again
      if (err.message?.includes('403') || err.message?.includes('Permission denied') || err.status === 403) {
        // @ts-ignore
        if (window.aistudio) {
          try {
            // @ts-ignore
            await window.aistudio.openSelectKey();
            // Retry logic could be added here, but for now let's just ask the user to try again
            setError("Permission denied. Please select a valid API key with access to the model and try again.");
            return;
          } catch (e) {
            console.error("Failed to open key selector:", e);
          }
        }
      }
      
      setError(err.message || "Ошибка генерации. Пожалуйста, попробуйте снова.");
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#1a1a1a] text-white font-sans selection:bg-pink-500 selection:text-white">
      <div className="max-w-7xl mx-auto p-4 md:p-8 grid grid-cols-1 lg:grid-cols-2 gap-8">
        
        {/* Left Panel: Controls */}
        <div className="space-y-8">
          <div className="space-y-2">
            <h1 className="text-4xl md:text-5xl font-bold tracking-tight bg-gradient-to-r from-pink-500 to-violet-500 bg-clip-text text-transparent">
              ToonAvatar Gen
            </h1>
            <p className="text-gray-400 text-lg">
              Превратите ваши фото в 3D-персонажей в стиле Pixar.
            </p>
          </div>

          {/* Upload Section */}
          <div className="space-y-4">
            <h2 className="text-xl font-semibold flex items-center gap-2">
              <Upload className="w-5 h-5 text-pink-500" />
              Референсные фото (1-4)
            </h2>
            
            <div className="grid grid-cols-4 gap-4">
              {referenceImages.map((img, idx) => (
                <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border border-white/10 group">
                  <img src={img} alt={`Ref ${idx}`} className="w-full h-full object-cover" />
                  <button 
                    onClick={() => removeImage(idx)}
                    className="absolute top-1 right-1 p-1 bg-black/50 rounded-full opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-500"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
              
              {referenceImages.length < 4 && (
                <label className="aspect-square rounded-xl border-2 border-dashed border-white/20 flex flex-col items-center justify-center cursor-pointer hover:border-pink-500/50 hover:bg-white/5 transition-colors">
                  <Upload className="w-6 h-6 text-gray-400 mb-2" />
                  <span className="text-xs text-gray-500">Загрузить</span>
                  <input type="file" accept="image/*" multiple className="hidden" onChange={handleFileChange} />
                </label>
              )}
            </div>
          </div>

          {/* Parameters */}
          <div className="space-y-6 bg-white/5 p-6 rounded-2xl border border-white/10">
            
            {/* Aspect Ratio */}
            <div className="space-y-3">
              <label className="text-sm font-medium text-gray-300">Соотношение сторон</label>
              <div className="grid grid-cols-4 gap-2">
                {(['1:1', '4:5', '9:16', '16:9'] as AspectRatio[]).map((ratio) => (
                  <button
                    key={ratio}
                    onClick={() => setParams(p => ({ ...p, aspectRatio: ratio }))}
                    className={cn(
                      "px-3 py-2 rounded-lg text-sm font-medium transition-all",
                      params.aspectRatio === ratio 
                        ? "bg-pink-500 text-white shadow-lg shadow-pink-500/20" 
                        : "bg-white/10 text-gray-400 hover:bg-white/20"
                    )}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            </div>

            {/* Toggles and Dropdowns */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
               {/* Glasses Toggle & Shape */}
               <div className="space-y-2">
                 <button
                  onClick={() => setParams(p => ({ ...p, hasGlasses: !p.hasGlasses }))}
                  className={cn(
                    "w-full flex items-center justify-between p-3 rounded-xl border transition-all",
                    params.hasGlasses
                      ? "border-pink-500 bg-pink-500/10 text-pink-400"
                      : "border-white/10 bg-white/5 text-gray-500 hover:bg-white/10"
                  )}
                >
                  <span className="text-sm font-bold uppercase tracking-wider">Очки</span>
                  <span className="text-sm">{params.hasGlasses ? 'ДА' : 'НЕТ'}</span>
                </button>
                
                {params.hasGlasses && (
                  <div className="relative group">
                    <select
                      value={params.glassesShape}
                      onChange={(e) => setParams(p => ({ ...p, glassesShape: e.target.value as GlassesShape }))}
                      className="w-full h-full absolute inset-0 opacity-0 cursor-pointer z-10"
                    >
                      {Object.keys(GLASSES_SHAPE_LABELS).map((key) => (
                        <option key={key} value={key}>
                          {GLASSES_SHAPE_LABELS[key as GlassesShape]}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center justify-between p-3 rounded-xl border border-white/10 bg-white/5 text-gray-300 hover:bg-white/10 transition-all">
                      <span className="text-xs text-gray-400 uppercase">Форма</span>
                      <span className="text-sm">{GLASSES_SHAPE_LABELS[params.glassesShape]}</span>
                    </div>
                  </div>
                )}
               </div>

              {/* Tie */}
              <div className="space-y-2">
                <button
                  onClick={() => setParams(p => ({ ...p, hasTie: !p.hasTie }))}
                  className={cn(
                    "w-full flex items-center justify-between p-3 rounded-xl border transition-all h-[50px]",
                    params.hasTie
                      ? "border-pink-500 bg-pink-500/10 text-pink-400"
                      : "border-white/10 bg-white/5 text-gray-500 hover:bg-white/10"
                  )}
                >
                  <span className="text-sm font-bold uppercase tracking-wider">Галстук</span>
                  <span className="text-sm">{params.hasTie ? 'ДА' : 'НЕТ'}</span>
                </button>
              </div>

              {/* Emotion */}
              <div className="col-span-1 md:col-span-2 space-y-2">
                <label className="text-sm font-medium text-gray-300">Эмоция</label>
                <div className="relative group">
                  <select
                    value={params.emotion}
                    onChange={(e) => setParams(p => ({ ...p, emotion: e.target.value as Emotion }))}
                    className="w-full h-full absolute inset-0 opacity-0 cursor-pointer z-10"
                  >
                    {Object.keys(EMOTION_LABELS).map((key) => (
                      <option key={key} value={key}>
                        {EMOTION_LABELS[key as Emotion]}
                      </option>
                    ))}
                  </select>
                  <div className={cn(
                    "flex items-center justify-between p-3 rounded-xl border border-white/10 bg-white/5 text-gray-300 transition-all group-hover:bg-white/10",
                    "border-pink-500/50"
                  )}>
                    <span className="text-sm">{EMOTION_LABELS[params.emotion]}</span>
                    <span className="text-xs text-gray-500">▼</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Text Inputs */}
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium text-gray-300">Описание одежды</label>
                <textarea
                  value={params.clothing}
                  onChange={(e) => setParams(p => ({ ...p, clothing: e.target.value }))}
                  className="w-full bg-black/20 border border-white/10 rounded-xl p-3 text-sm text-gray-200 focus:outline-none focus:border-pink-500/50 transition-colors resize-none h-20"
                  placeholder="Опишите одежду..."
                />
              </div>
              
              <div className="space-y-2">
                <label className="text-sm font-medium text-gray-300">Сцена / Атмосфера</label>
                <textarea
                  value={params.scene}
                  onChange={(e) => setParams(p => ({ ...p, scene: e.target.value }))}
                  className="w-full bg-black/20 border border-white/10 rounded-xl p-3 text-sm text-gray-200 focus:outline-none focus:border-pink-500/50 transition-colors resize-none h-20"
                  placeholder="Опишите фон и настроение..."
                />
              </div>
            </div>

          </div>

          {/* Generate Button */}
          <GenerateButton 
            onClick={handleGenerate} 
            disabled={referenceImages.length === 0 || isGenerating} 
            isGenerating={isGenerating}
          />
          
          {error && (
            <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-sm">
              {error}
            </div>
          )}
        </div>

        {/* Right Panel: Result */}
        <div className="relative min-h-[500px] bg-black/20 rounded-3xl border border-white/5 flex items-center justify-center overflow-hidden">
          
          {/* Background Grid Pattern */}
          <div className="absolute inset-0 opacity-10" 
               style={{ backgroundImage: 'radial-gradient(#fff 1px, transparent 1px)', backgroundSize: '24px 24px' }}>
          </div>

          {generatedImage ? (
            <div className="relative w-full h-full flex items-center justify-center p-8">
              <img 
                src={generatedImage} 
                alt="Generated Character" 
                className="max-w-full max-h-full rounded-lg shadow-2xl shadow-pink-500/20 object-contain"
              />
              <a 
                href={generatedImage} 
                download="toon-avatar.png"
                className="absolute bottom-8 right-8 p-4 bg-white text-black rounded-full shadow-lg hover:scale-105 transition-transform"
              >
                <Download className="w-6 h-6" />
              </a>
            </div>
          ) : (
            <div className="text-center space-y-4 p-8">
              <div className="w-24 h-24 bg-white/5 rounded-full flex items-center justify-center mx-auto mb-4 border border-white/10">
                <Sparkles className="w-10 h-10 text-white/20" />
              </div>
              <h3 className="text-xl font-medium text-white/40">Готовы к генерации</h3>
              <p className="text-sm text-white/20 max-w-xs mx-auto">
                Загрузите фото и настройте параметры для создания 3D-аватара.
              </p>
            </div>
          )}

          {isGenerating && (
            <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center z-10">
              <Loader2 className="w-12 h-12 text-pink-500 animate-spin mb-4" />
              <p className="text-pink-200 font-medium animate-pulse">Создаём шедевр...</p>
              <p className="text-xs text-white/40 mt-2">Это может занять до 30 секунд</p>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}

function GenerateButton({ onClick, disabled, isGenerating }: { onClick: () => void, disabled: boolean, isGenerating: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "w-full py-4 rounded-xl font-bold text-lg tracking-wide uppercase transition-all relative overflow-hidden group",
        disabled 
          ? "bg-white/5 text-white/20 cursor-not-allowed" 
          : "bg-gradient-to-r from-pink-600 to-violet-600 text-white hover:shadow-lg hover:shadow-pink-500/25 active:scale-[0.98]"
      )}
    >
      <span className="relative z-10 flex items-center justify-center gap-2">
        {isGenerating ? 'Генерирую...' : 'Сгенерировать'}
        {!isGenerating && <Sparkles className="w-5 h-5" />}
      </span>
      {!disabled && (
        <div className="absolute inset-0 bg-gradient-to-r from-pink-500 to-violet-500 opacity-0 group-hover:opacity-100 transition-opacity" />
      )}
    </button>
  );
}
