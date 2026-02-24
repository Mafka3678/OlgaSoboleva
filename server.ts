import express from "express";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";

const app = express();
const PORT = 3000;

// Increase payload limit for base64 image uploads
app.use(express.json({ limit: '50mb' }));

// API Routes
app.post("/api/generate", async (req, res) => {
  try {
    const { images, prompt, aspectRatio, apiKey } = req.body;

    if (!apiKey) {
      return res.status(400).json({ error: "API Key is required" });
    }

    // Initialize GenAI with the user-provided key (required for image generation models)
    const ai = new GoogleGenAI({ apiKey });

    // Construct the full prompt
    const fullPrompt = `
      Generate a high-quality 3D Pixar-style cartoon character based on the provided reference images.
      
      Character Description:
      - Style: 3D render, cute doll-like woman, Pixar/Disney style.
      - Appearance: Based on the facial features of the person in the reference images, but stylized as a cute 3D cartoon character.
      - Expression: ${prompt.emotion || 'Cheerful and flirty'}.
      - Clothing: ${prompt.clothing || 'Stylish black men\'s business suit with a tie'}.
      - Accessories: ${prompt.glasses ? 'Wearing glasses' : 'No glasses'}. ${prompt.tie ? 'Wearing a tie' : ''}.
      - Setting: ${prompt.scene || 'Bright studio lighting, detailed background'}.
      - Vibe: Fun, flirty, high quality, detailed.
      
      Important: Ensure the character looks like a high-end 3D render.
    `;

    const parts = [];
    
    // Add reference images
    if (images && Array.isArray(images)) {
      images.forEach((imgData: string) => {
        // imgData is expected to be base64 string without the data:image/xxx;base64, prefix
        // or we handle it on the client side to strip it.
        // Let's assume client sends pure base64 or we strip it here.
        const base64Data = imgData.replace(/^data:image\/\w+;base64,/, "");
        parts.push({
          inlineData: {
            data: base64Data,
            mimeType: "image/jpeg", // Assuming jpeg/png, GenAI handles standard types
          },
        });
      });
    }

    // Add text prompt
    parts.push({ text: fullPrompt });

    // Map aspect ratio to API format
    // Supported: "1:1", "3:4", "4:3", "9:16", "16:9"
    // User requested: 1:1, 4:5, 9:16, 16:9
    // 4:5 is not explicitly supported in the docs provided ("1:1", "3:4", "4:3", "9:16", "16:9").
    // We will map 4:5 to 3:4 as the closest vertical approximation or just use 1:1 if strict.
    // Let's use 3:4 for 4:5 request.
    let targetAspectRatio = aspectRatio;
    if (aspectRatio === "4:5") targetAspectRatio = "3:4"; 

    const response = await ai.models.generateContent({
      model: 'gemini-3-pro-image-preview',
      contents: {
        parts: parts,
      },
      config: {
        imageConfig: {
          aspectRatio: targetAspectRatio || "1:1",
          imageSize: "1K", // Can be 2K or 4K if needed, but 1K is faster for demo
        },
      },
    });

    // Extract image
    let generatedImage = null;
    if (response.candidates?.[0]?.content?.parts) {
      for (const part of response.candidates[0].content.parts) {
        if (part.inlineData) {
          generatedImage = `data:image/png;base64,${part.inlineData.data}`;
          break;
        }
      }
    }

    if (generatedImage) {
      res.json({ image: generatedImage });
    } else {
      console.error("No image found in response", response);
      res.status(500).json({ error: "Failed to generate image. The model might have refused the request." });
    }

  } catch (error: any) {
    console.error("Generation error:", error);
    res.status(500).json({ error: error.message || "Internal server error" });
  }
});

// Vite middleware for development
if (process.env.NODE_ENV !== "production") {
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
}

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
