export default async (request) => {
  if (request.method !== "POST") {
    return Response.json(
      { error: "Method not allowed" },
      { status: 405, headers: { Allow: "POST" } }
    );
  }

  const apiKey = Netlify.env.get("INTERTRAFF_API_KEY");

  if (!apiKey) {
    console.error("Missing INTERTRAFF_API_KEY environment variable.");
    return Response.json(
      { error: "Recognition service is not configured." },
      { status: 500 }
    );
  }

  try {
    const body = await request.json();
    const imageDataUrl = body?.image;

    if (typeof imageDataUrl !== "string") {
      return Response.json({ error: "Missing image." }, { status: 400 });
    }

    // Accept JPEG, PNG, or WebP data URLs.
    const match = imageDataUrl.match(
      /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/
    );

    if (!match) {
      return Response.json(
        { error: "Image must be a JPEG, PNG, or WebP data URL." },
        { status: 400 }
      );
    }

    const mimeType = match[1];
    const base64 = match[2].replace(/\s/g, "");
    const bytes = Uint8Array.from(atob(base64), character =>
      character.charCodeAt(0)
    );

    // Basic upload-size guard. Adjust if your plan permits larger images.
    const maxBytes = 10 * 1024 * 1024;
    if (bytes.byteLength > maxBytes) {
      return Response.json(
        { error: "Image is too large. Choose an image under 10 MB." },
        { status: 413 }
      );
    }

    const extension =
      mimeType === "image/png" ? "png" :
      mimeType === "image/webp" ? "webp" :
      "jpg";

    const form = new FormData();
    form.append(
      "files",
      new Blob([bytes], { type: mimeType }),
      `parking-photo.${extension}`
    );

    const uploadResponse = await fetch(
      "https://api.intertraff.ai/UploadJpeg",
      {
        method: "POST",
        headers: { "X-API-Key": apiKey },
        body: form
      }
    );

    const uploadText = await uploadResponse.text();

    if (!uploadResponse.ok) {
      console.error("Intertraff upload failed:", uploadResponse.status, uploadText);
      return Response.json(
        { error: `Image upload failed (${uploadResponse.status}).` },
        { status: 502 }
      );
    }

    let uploadResult;
    try {
      uploadResult = JSON.parse(uploadText);
    } catch {
      uploadResult = uploadText;
    }

    // The docs describe a numeric image ID. Handle common JSON response shapes.
    const imageId =
      typeof uploadResult === "number" || typeof uploadResult === "string"
        ? uploadResult
        : uploadResult?.Image_url ??
          uploadResult?.image_url ??
          uploadResult?.imageId ??
          uploadResult?.image_id ??
          uploadResult?.id;

    if (imageId == null || imageId === "") {
      console.error("Unexpected Intertraff upload response:", uploadResult);
      return Response.json(
        { error: "Upload succeeded, but no image ID was returned." },
        { status: 502 }
      );
    }

    const params = new URLSearchParams({
      Image_url: String(imageId),
      GA: "eu"
    });

    const detectionResponse = await fetch(
      `https://api.intertraff.ai/ObjectDetection?${params}`,
      { headers: { "X-API-Key": apiKey } }
    );

    const detectionText = await detectionResponse.text();

    if (!detectionResponse.ok) {
      console.error(
        "Intertraff detection failed:",
        detectionResponse.status,
        detectionText
      );
      return Response.json(
        { error: `Vehicle recognition failed (${detectionResponse.status}).` },
        { status: 502 }
      );
    }

    let result;
    try {
      result = JSON.parse(detectionText);
    } catch {
      console.error("Unexpected Intertraff detection response:", detectionText);
      return Response.json(
        { error: "Recognition service returned an unexpected response." },
        { status: 502 }
      );
    }

    // Intertraff may return an array of detections; send it through unchanged.
    return Response.json(result);
  } catch (error) {
    console.error("Recognition function error:", error);
    return Response.json(
      { error: "Could not process the recognition request." },
      { status: 500 }
    );
  }
};
