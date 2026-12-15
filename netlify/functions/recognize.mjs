export default async (request) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const apiKey = Netlify.env.get("INTERTRAFF_API_KEY");
  if (!apiKey) {
    return Response.json({ error: "Server API key is not configured" }, { status: 500 });
  }

  try {
    const { image } = await request.json();
    if (!image) {
      return Response.json({ error: "Missing image" }, { status: 400 });
    }

    // Browser sends a data URL; convert it to bytes for the provider.
    const base64 = image.split(",").pop();
    const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));

    const upload = await fetch("https://api.intertraff.ai/UploadJpeg", {
      method: "POST",
      headers: {
        "X-API-Key": apiKey,
        "Content-Type": "image/jpeg"
      },
      body: bytes
    });

    if (!upload.ok) {
      return Response.json(
        { error: `Intertraff upload failed (${upload.status})` },
        { status: 502 }
      );
    }

    const uploadResult = await upload.json();
    const imageId = uploadResult.image_id ?? uploadResult.id;

    if (imageId == null) {
      console.error("Unexpected upload response:", uploadResult);
      return Response.json({ error: "Could not read uploaded image ID" }, { status: 502 });
    }

    const params = new URLSearchParams({
      Image_url: String(imageId),
      GA: "eu",
      Detect_license_plate: "true",
      Detect_make_and_model: "true"
    });

    const detection = await fetch(
      `https://api.intertraff.ai/ObjectDetection?${params}`,
      { headers: { "X-API-Key": apiKey } }
    );

    if (!detection.ok) {
      return Response.json(
        { error: `Intertraff detection failed (${detection.status})` },
        { status: 502 }
      );
    }

    return Response.json(await detection.json());
  } catch (error) {
    console.error("Recognition proxy error:", error);
    return Response.json({ error: "Recognition request failed" }, { status: 500 });
  }
};
